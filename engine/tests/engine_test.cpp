#include "s106/capture.hpp"

#include <algorithm>
#include <cstdio>
#include <ctime>
#include <random>

using namespace s106;

static int failures = 0;
#define CHECK(expression)                                                    \
  do {                                                                       \
    if (!(expression)) {                                                     \
      if (++failures < 30)                                                   \
        std::printf("%s:%d: %s\n", __FILE__, __LINE__, #expression);         \
    }                                                                        \
  } while (0)

static std::int64_t dec(const char* text) { return parse_decimal(text).value(); }
static bool has(const std::string& text, const char* part) {
  return text.find(part) != std::string::npos;
}

// The first gap, or an empty one when the check before this has already failed.
static Gap gap_of(const Report& report) { return report.gaps.empty() ? Gap{} : report.gaps[0]; }

static void check_text(Capture& capture, const std::string& text) {
  capture.feed(text);
  capture.finish();
}

static const char* const kExample[] = {
    "seq,time_ms,action,side,price,size\n",
    "101,1000,empty,,,\n101,1000,add,offer,100.03,40\n",
    "102,2000,add,offer,100.05,60\n",
    "103,3000,add,bid,99.98,70\n",
    "104,4000,add,bid,100.00,50\n",
    "105,5000,fill,bid,100.00,20\n",
    "106,6000,cancel,bid,100.00,30\n",
    "107,7000,add,offer,100.02,25\n"};

static std::string example(int without = 0) {
  std::string text;
  for (int i = 0; i < 8; ++i)
    if (i == 0 || 100 + i != without) text += kExample[i];
  return text;
}

static void decimals() {
  CHECK(dec("100.03") == 10'003'000'000);
  CHECK(format_decimal(dec("0.00100000")) == "0.001");
  CHECK(format_decimal(dec("-20")) == "-20");
  CHECK(dec("1.000000000") == dec("1"));
  for (const char* bad : {"", ".", "-", "1.2.3", "1e5", " 1", "0.000000001", "99999999999999"})
    CHECK(!parse_decimal(bad));
}

static void complete_example() {
  Capture capture;
  check_text(capture, example());
  CHECK(capture.trust() == Trust::Trusted);
  CHECK(capture.report().received == 7);
  CHECK(capture.report().gaps.empty());
  CHECK(capture.at(6).trusted().spread() == dec("0.04"));
  CHECK(capture.at(3).trusted().spread() == dec("0.03"));  // stepping back
  CHECK(has(report_json(capture), "\"trusted_share\":1.000000"));
}

static void lost_106() {
  Capture capture;
  check_text(capture, example(106));
  const Report report = capture.report();
  CHECK(capture.trust() == Trust::InDoubt);
  CHECK(report.received == 6 && report.missing == 1 && report.in_doubt == 1);
  CHECK(report.trusted_through == 105u);
  CHECK(report.gaps.size() == 1);
  CHECK(gap_of(report).first == 106 && gap_of(report).last == 106);
  CHECK(gap_of(report).found_at == 107 && !gap_of(report).repaired_index);
  CHECK(report.doubt_ms == 2000);
  const Replayer& end = capture.at(5);
  CHECK(end.trusted().spread() == dec("0.03"));
  CHECK(end.assumed().spread() == dec("0.02"));
  CHECK(has(find_json(capture, 106), "\"gap\":{\"cause\":\"missing\""));
  CHECK(has(find_json(capture, 105), "\"index\":4,\"matches\":1"));
  const std::string sound = capture.sound();
  CHECK(has(sound, "105,") && !has(sound, "107,"));
}

// How wrong prices got is only known once a snapshot shows the real book.
static void damage_done() {
  Capture open_gap;
  check_text(open_gap, example(106));
  CHECK(!gap_of(open_gap.report()).damage);

  // The real book: 100.00 was cancelled, everything else had arrived.
  Capture capture;
  check_text(capture, example(106) +
                          "108,8000,snapshot,offer,100.02,25\n108,8000,snapshot,offer,100.03,40\n"
                          "108,8000,snapshot,offer,100.05,60\n108,8000,snapshot,bid,99.98,70\n");
  const auto found = gap_of(capture.report()).damage;
  CHECK(found && found->compared == 5 && found->wrong == 1 && found->price == dec("0.02"));
  CHECK(has(report_json(capture), "\"levels_compared\":5,\"levels_wrong\":1,\"price_error\":\"0.02\""));

  const Damage none = damage(capture.at(6).trusted(), capture.at(6).trusted());
  CHECK(none.compared == 4 && none.wrong == 0 && none.price == 0);
  CHECK(damage(Book{}, capture.at(6).trusted()).wrong == 4);
  CHECK(damage(capture.at(6).trusted(), Book{}).wrong == 4);
}

static void market_history() {
  Capture empty;
  CHECK(history_json(empty, 10, 10) == "null");
  Capture capture;
  check_text(capture, example(106));
  const std::string all = history_json(capture, 6, 8);
  CHECK(has(all, "\"at\":5,\"trusted\":false,\"bid\":\"100\",\"offer\":\"100.02\""));
  CHECK(has(all, "\"at\":4,\"trusted\":true"));
  // More columns than messages, and sizes nobody should ask for.
  CHECK(!history_json(capture, 100000, 100000).empty() && !history_json(capture, 0, 0).empty());
}

static void csv_rules() {
  Capture repeated;
  check_text(repeated, example() + "107,7000,add,offer,100.02,25\n105,8000,add,bid,1,1\n");
  CHECK(repeated.report().ignored == 2);
  CHECK(repeated.trust() == Trust::Trusted);

  Capture impossible;
  check_text(impossible, example(104));
  CHECK(impossible.report().gaps.size() == 1);

  Capture below_zero;
  check_text(below_zero, example() + "108,8000,add,bid,99,1\n108,8000,cancel,bid,99.98,71\n");
  CHECK(below_zero.report().gaps.size() == 1);
  CHECK(gap_of(below_zero.report()).cause == Cause::Impossible);
  CHECK(below_zero.at(7).trusted().bids().size() == 1);  // nothing half applied

  Capture no_start;
  check_text(no_start, "seq,action,side,price,size\r\n1,set,bid,10,1\r\n2,set,bid,10,2");
  CHECK(no_start.trust() == Trust::NoSnapshot);
  CHECK(no_start.report().in_doubt == 2);
  CHECK(has(report_json(no_start), "\"trusted_share\":0.000000"));

  Capture bad;
  check_text(bad, example() + "x,1,add,bid,1,1\n108,1,add,bid,0.000000001,1\n");
  CHECK(bad.unreadable() == 2 && bad.first_unreadable_line() == 10);

  // One bad row spoils the whole message, until the next snapshot.
  const std::string open = "seq,action,side,price,size\n1,snapshot,bid,10,1\n1,snapshot,offer,11,1\n";
  for (const std::string row : {"2,set,bid,9,x\n", "x,set,bid,9,1\n", "2,put,bid,9,1\n", "2,set,both,9,1\n"}) {
    for (const bool before : {true, false}) {
      const std::string good = "2,set,bid,9,1\n";
      const std::string both = open + (before ? row + good : good + row) + "3,set,bid,8,1\n";
      Capture partial;
      check_text(partial, both);
      const Report report = partial.report();
      CHECK(partial.trust() != Trust::Trusted && partial.unreadable() == 1);
      CHECK(report.missing == 0 && report.gaps.back().cause == Cause::Unreadable);
      CHECK(!has(partial.sound(), "\n2,") && !has(partial.sound(), "\n3,"));
      Capture mended;
      check_text(mended, both + "4,snapshot,bid,10,1\n");
      CHECK(mended.trust() == Trust::Trusted);
    }
  }

  // A repeated row is not a new snapshot that holds nothing else.
  for (const char* again : {"1,snapshot,offer,11,1\n", "1,snapshot,bid,10,1\n1,snapshot,offer,11,1\n"}) {
    Capture twice;
    check_text(twice, open + again + "2,set,bid,9,1\n");
    CHECK(twice.trust() == Trust::Trusted && twice.report().gaps.empty());
    CHECK(twice.at(1).trusted().bids().size() == 2 && twice.at(1).trusted().offers().size() == 1);
  }

  // Rows that follow a repeated one still belong to the message.
  Capture partly;
  check_text(partly, open + "2,set,bid,10,2\n2,set,bid,10,2\n2,set,offer,11,5\n3,set,bid,9,1\n");
  CHECK(partly.trust() == Trust::Trusted && partly.report().ignored == 1);
  CHECK(partly.at(partly.entries().size() - 1).trusted().offers().begin()->second == parse_decimal("5"));
  Capture again;
  check_text(again, partly.sound());
  CHECK(again.at(again.entries().size() - 1).trusted().offers().begin()->second == parse_decimal("5"));

  // Zero is a time like any other.
  Capture zero;
  check_text(zero, "seq,time_ms,action,side,price,size\n1,0,set,bid,9,1\n2,1000,snapshot,bid,10,1\n3,2000,set,bid,9,1\n");
  CHECK(has(report_json(zero), "\"start_ms\":0,") && has(report_json(zero), "\"duration_ms\":2000"));
  CHECK(has(report_json(zero), "\"trusted_share\":0.500000"));

  // Repeats say nothing about how much can be trusted.
  std::string repeats = "seq,action,side,price,size\n";
  for (int i = 0; i < 100; ++i) repeats += "1,set,bid,10,1\n";
  Capture never;
  check_text(never, repeats);
  CHECK(never.report().ignored == 99);
  CHECK(has(report_json(never), "\"trusted_share\":0.000000"));

  Capture nonsense;
  check_text(nonsense, "hello\nworld\n");
  CHECK(nonsense.entries().empty() && nonsense.unreadable() == 2);
  CHECK(has(report_json(nonsense), "\"format\":\"unknown\""));
  Capture nothing;
  check_text(nothing, "");
  CHECK(has(report_json(nothing), "\"received\":0"));
  CHECK(book_json(nothing, 0, 5) == "null");
}

// The worked example in Kraken's documentation, with its published checksum.
static void kraken_published_checksum() {
  Capture capture;
  check_text(capture, R"({"channel":"book","type":"snapshot","data":[{"symbol":"BTC/USD","bids":[{"price":45283.5,"qty":0.1},{"price":45283.4,"qty":1.54582015},{"price":45282.1,"qty":0.1},{"price":45281.0,"qty":0.1},{"price":45280.3,"qty":1.54592586},{"price":45279.0,"qty":7.99e-2},{"price":45277.6,"qty":0.03310103},{"price":45277.5,"qty":0.3},{"price":45277.3,"qty":1.54602737},{"price":45276.6,"qty":0.15445238}],"asks":[{"price":45285.2,"qty":0.001},{"price":45286.4,"qty":1.54571953},{"price":45286.6,"qty":1.54571109},{"price":45289.6,"qty":1.5456091100},{"price":45290.2,"qty":0.1589066},{"price":45291.8,"qty":1.54553491},{"price":45294.7,"qty":0.04454749},{"price":45296.1,"qty":0.3538},{"price":45297.5,"qty":0.09945542},{"price":45299.5,"qty":0.18772827}],"checksum":3310070434}]})");
  CHECK(capture.trust() == Trust::Trusted);
  CHECK(capture.report().gaps.empty());
}

static std::vector<Change> levels_of(const Book& book);
static std::string levels(const std::vector<Change>& all, Side side);
static bool same(const Book& a, const Book& b);

// A snapshot that disagrees with its own checksum replaces nothing.
static void kraken_bad_snapshot() {
  Book book;
  book.apply({Side::Bid, true, dec("10"), dec("1")});
  book.apply({Side::Offer, true, dec("11"), dec("1")});
  const auto snapshot = [&](const std::string& second, bool wrong) {
    const auto all = levels_of(book);
    return R"({"channel":"book","type":"snapshot","data":[{"symbol":"A/B","timestamp":"2026-12-24T00:00:0)" +
           second + R"(.0Z","bids":)" + levels(all, Side::Bid) + ",\"asks\":" +
           levels(all, Side::Offer) + ",\"checksum\":" +
           std::to_string(book.checksum(0, 0) + (wrong ? 1 : 0)) + "}]}\n";
  };
  Capture capture;
  check_text(capture, snapshot("1", false) + snapshot("2", true));
  const Report report = capture.report();
  CHECK(capture.trust() == Trust::InDoubt);
  CHECK(report.gaps.size() == 1 && gap_of(report).cause == Cause::Checksum);
  CHECK(!gap_of(report).repaired_index && report.doubt_ms == 1000);
  CHECK(same(capture.at(1).trusted(), book));
  Capture mended;
  check_text(mended, snapshot("1", false) + snapshot("2", true) + snapshot("3", false));
  CHECK(mended.trust() == Trust::Trusted && mended.report().doubt_ms == 2000);

  // A line cut short may have held a change, and Kraken has no numbers to show it.
  for (const std::string line :
       {R"({"channel":"bo)", R"({"channel":"book","type":"update","data":[]})",
        R"({"channel":"book","type":"update","data":[{"bids":[],"asks":[],"checksum":1}]})",
        R"({"channel":"book","type":"update","data":[{"symbol":"A/B","bids":[],"asks":[]}]})",
        R"({"channel":"book","type":"update","data":[{"symbol":"A/B","bids":[{"price":"x","qty":1}],"checksum":1}]})",
        R"({"channel":"book","data":[{"symbol":"A/B","bids":[],"asks":[],"checksum":1}]})",
        R"({"channel":"book","type":"update","data":[{"symbol":"A/B","asks":[],"checksum":1}]})",
        R"({"data":[]})", "not json"}) {
    Capture cut;
    check_text(cut, snapshot("1", false) + line + "\n");
    CHECK(cut.trust() == Trust::InDoubt && cut.report().gaps.size() == 1);
    CHECK(gap_of(cut.report()).cause == Cause::Unreadable && cut.unreadable() == 1);
  }
  // A heartbeat, or another market's message, is not a fault.
  Capture other;
  check_text(other, snapshot("1", false) + R"({"channel":"heartbeat"})" + "\n" +
                        R"({"channel":"book","type":"update","data":[{"symbol":"C/D","bids":[],"asks":[],"checksum":1}]})" + "\n");
  CHECK(other.trust() == Trust::Trusted && other.unreadable() == 0);
}

static void coinbase_connection() {
  const std::string open =
      R"({"channel":"l2_data","timestamp":"2026-12-24T00:00:01.5Z","sequence_num":0,"events":[{"type":"snapshot","product_id":"A-B","updates":[{"side":"bid","price_level":"10","new_quantity":"1"},{"side":"offer","price_level":"11","new_quantity":"1"}]}]})"
      "\n";
  const auto other = [](int seq) {
    return R"({"channel":"heartbeats","timestamp":"2026-12-24T00:00:02Z","sequence_num":)" +
           std::to_string(seq) + "}\n";
  };
  Capture capture;
  check_text(capture, open + other(1) + other(2) + open + other(1));
  CHECK(capture.trust() == Trust::Trusted);
  CHECK(capture.report().gaps.size() == 1);
  CHECK(gap_of(capture.report()).cause == Cause::Restart);
  CHECK(gap_of(capture.report()).repaired_index == 3u);
  CHECK(capture.report().missing == 0);
  CHECK(capture.entries()[0].message.time_ms == 1'798'070'401'500);

  // The new connection may speak before its snapshot arrives.
  Capture late;
  check_text(late, open + other(1) + other(0) + other(1) + open);
  CHECK(late.report().gaps.size() >= 1 && late.trust() == Trust::Trusted);
  CHECK(late.report().missing == 0);

  // A message whose number was read but whose contents were not. The next number
  // follows on, so only the message itself can put the book in doubt.
  for (const std::string rest : {
           R"("channel":"l2_data"})", R"("channel":"l2_data","events":{}})", R"("events":[]})",
           R"("channel":"l2_data","events":[{"type":"snapshot","product_id":"A-B"}]})",
           R"("channel":"l2_data","events":[{"type":"update","product_id":"A-B","updates":{}}]})",
           R"("channel":"l2_data","events":[{"product_id":"A-B","updates":[]}]})",
           R"("channel":"l2_data","events":[{"type":"update","updates":[]}]})",
           R"("channel":"l2_data","events":[{"type":"update","product_id":"A-B","updates":[{"side":"bid","price_level":"x","new_quantity":"1"}]}]})"}) {
    Capture hollow;
    check_text(hollow, open + R"({"sequence_num":1,)" + rest + "\n" + other(2));
    const Report report = hollow.report();
    CHECK(hollow.trust() == Trust::InDoubt && hollow.unreadable() == 1 && report.missing == 0);
    CHECK(report.gaps.size() == 1 && gap_of(report).cause == Cause::Unreadable);
    CHECK(hollow.at(2).trusted().bids().size() == 1);
  }

  Capture absent("C-D");
  check_text(absent, open);
  CHECK(absent.markets().size() == 1 && absent.trust() == Trust::NoSnapshot);
}

// A made-up market, written the way each exchange would send it.
struct Market {
  std::mt19937 random;
  Book book;
  std::vector<Change> step() {
    std::vector<Change> changes;
    for (unsigned n = 1 + random() % 3; n > 0; --n) {
      const Side side = random() % 2 ? Side::Bid : Side::Offer;
      const std::int64_t price =
          ((side == Side::Bid ? 1000 : 1015) + static_cast<std::int64_t>(random() % 14)) *
          10'000'000;
      const Change change{side, true, price, static_cast<std::int64_t>(random() % 5) * 25'000'000};
      changes.push_back(change);
      book.apply(change);
    }
    return changes;
  }
};

static std::vector<Change> levels_of(const Book& book) {
  std::vector<Change> all;
  for (const auto& [price, size] : book.bids()) all.push_back({Side::Bid, true, price, size});
  for (const auto& [price, size] : book.offers()) all.push_back({Side::Offer, true, price, size});
  return all;
}

static std::string coinbase_line(std::uint64_t seq, bool snapshot, const std::vector<Change>& all) {
  std::string updates;
  for (const Change& c : all) {
    if (!updates.empty()) updates += ',';
    updates += std::string(R"({"side":")") + (c.side == Side::Bid ? "bid" : "offer") +
               R"(","price_level":")" + format_decimal(c.price) + R"(","new_quantity":")" +
               format_decimal(c.size) + "\"}";
  }
  return R"({"channel":"l2_data","timestamp":"2026-12-24T00:00:00Z","sequence_num":)" +
         std::to_string(seq) + R"(,"events":[{"type":")" + (snapshot ? "snapshot" : "update") +
         R"(","product_id":"A-B","updates":[)" + updates + "]}]}\n";
}

static std::string pairs(const std::vector<Change>& all, Side side) {
  std::string out;
  for (const Change& c : all) {
    if (c.side != side) continue;
    if (!out.empty()) out += ',';
    out += "[\"" + format_decimal(c.price) + "\",\"" + format_decimal(c.size) + "\"]";
  }
  return "[" + out + "]";
}

static std::string levels(const std::vector<Change>& all, Side side) {
  std::string out;
  for (const Change& c : all) {
    if (c.side != side) continue;
    if (!out.empty()) out += ',';
    out += "{\"price\":" + format_decimal(c.price) + ",\"qty\":" + format_decimal(c.size) + "}";
  }
  return "[" + out + "]";
}

static bool same(const Book& a, const Book& b) {
  return a.bids() == b.bids() && a.offers() == b.offers();
}

// Messages are removed at random. Every loss must be reported exactly, and
// every book the engine vouches for must equal the one built from all messages.
static void coinbase_losses() {
  for (unsigned run = 0; run < 200; ++run) {
    Market market{std::mt19937(run), {}};
    Capture capture;
    std::uint64_t lost = 0, pending = 0;
    for (std::uint64_t seq = 0; seq < 300; ++seq) {
      const bool snapshot = seq == 0 || market.random() % 50 == 0;
      const auto changes = snapshot ? levels_of(market.book) : market.step();
      if (seq > 0 && market.random() % 30 == 0) {
        ++pending;
        continue;
      }
      lost += pending;
      pending = 0;
      capture.feed(coinbase_line(seq, snapshot, changes));
      if (capture.trust() == Trust::Trusted)
        CHECK(same(capture.at(capture.entries().size() - 1).trusted(), market.book));
    }
    CHECK(capture.report().missing == lost);

    // What is exported must read back with nothing in doubt.
    Capture again;
    check_text(again, capture.sound());
    CHECK(again.report().in_doubt == 0);
  }
}

static void binance_losses() {
  Capture hollow;
  check_text(hollow,
             R"({"lastUpdateId":5,"bids":[["10","1"]],"asks":[["11","1"]]})" "\n"
             R"({"e":"depthUpdate","E":1,"s":"AB","U":6,"u":7,"b":[["9","1"]]})" "\n"
             R"({"e":"depthUpdate","E":2,"s":"AB","U":8,"u":9,"b":[],"a":[]})" "\n");
  CHECK(hollow.trust() == Trust::InDoubt && hollow.report().missing == 0);
  CHECK(gap_of(hollow.report()).cause == Cause::Unreadable);

  // An unreadable event newer than the snapshot spoils it. A later snapshot does not need it.
  const std::string damaged = R"({"e":"depthUpdate","E":1,"s":"AB","U":11,"u":11,"b":[["9","1"]],"a":[["12","x"]]})" "\n";
  const std::string next = R"({"e":"depthUpdate","E":2,"s":"AB","U":12,"u":12,"b":[["8","1"]],"a":[]})" "\n";
  const auto fetched = [](const char* at) {
    return std::string(R"({"lastUpdateId":)") + at + R"(,"bids":[["10","1"]],"asks":[["11","1"]]})" "\n";
  };
  // Binance's snapshot has no time, so the clock starts with the first event.
  Capture clock;
  check_text(clock, fetched("10") +
                        R"({"e":"depthUpdate","E":500000,"s":"AB","U":12,"u":12,"b":[],"a":[]})" "\n"
                        R"({"e":"depthUpdate","E":501000,"s":"AB","U":13,"u":13,"b":[],"a":[]})" "\n");
  CHECK(clock.report().doubt_ms == 1000 && gap_of(clock.report()).start_ms == 500000);

  Capture folded;
  check_text(folded, damaged + next + fetched("10"));
  CHECK(folded.trust() != Trust::Trusted && !has(folded.sound(), "depthUpdate"));
  Capture later;
  check_text(later, damaged + next + fetched("10") + fetched("11"));
  CHECK(later.trust() == Trust::Trusted && later.report().trusted_through == 12u);

  // Snapshots ahead of the stream, answered in the wrong order.
  const auto event = [](const char* id) {
    return std::string(R"({"e":"depthUpdate","E":3,"s":"AB","U":)") + id + R"(,"u":)" + id +
           R"(,"b":[],"a":[["12","x"]]})" "\n";
  };
  for (const std::string& before : {std::string(), next}) {
    Capture swapped;
    check_text(swapped, before + R"({"lastUpdateId":110,"bids":[["7","1"]],"asks":[["11","1"]]})" "\n" + fetched("105"));
    CHECK(swapped.trust() == Trust::Trusted && swapped.report().trusted_through == 110u);
    CHECK(swapped.at(swapped.entries().size() - 1).trusted().bids().begin()->first == parse_decimal("7"));
  }
  // Once that book is in doubt, an older but whole one is worth having.
  Capture spoiled;
  check_text(spoiled, next + fetched("110") + event("13") + fetched("14"));
  CHECK(spoiled.trust() == Trust::Trusted && spoiled.report().trusted_through == 14u);

  // A file full of old snapshots must not make the engine copy the same updates for ever.
  std::string stale = fetched("10");
  for (int i = 11; i < 211; ++i) {
    const auto id = std::to_string(i);
    stale += R"({"e":"depthUpdate","E":)" + id + R"(,"s":"AB","U":)" + id + R"(,"u":)" + id +
             R"(,"b":[["9","1"]],"a":[]})" "\n";
  }
  for (int i = 0; i < 200; ++i) stale += fetched("10");
  Capture bounded;
  check_text(bounded, stale);
  std::size_t copied = 0;
  for (const Entry& entry : bounded.entries())
    if (entry.message.out_of_band) copied += entry.message.changes.size() - 2;
  CHECK(copied == 5 * 200);
  CHECK(bounded.trust() == Trust::Trusted && bounded.report().trusted_through == 210u);

  int snapshots_used = 0;
  for (unsigned run = 0; run < 300; ++run) {
    Market market{std::mt19937(run), {}};
    std::vector<std::string> events;
    std::vector<Book> books;
    std::vector<std::uint64_t> last;
    std::uint64_t id = 1000;
    for (int i = 0; i < 300; ++i) {
      const auto changes = market.step();
      const std::uint64_t first = id + 1;
      id += 1 + market.random() % 9;
      events.push_back(R"({"stream":"ab@depth","data":{"e":"depthUpdate","E":)" +
                       std::to_string(1'000'000 + i * 100) + R"(,"s":"AB","U":)" +
                       std::to_string(first) + ",\"u\":" + std::to_string(id) +
                       ",\"b\":" + pairs(changes, Side::Bid) +
                       ",\"a\":" + pairs(changes, Side::Offer) + "}}\n");
      books.push_back(market.book);
      last.push_back(id);
    }
    Capture capture;
    std::uint64_t lost = 0, seen = 0;
    for (int i = 0; i < 300; ++i) {
      if (i == 4 || market.random() % 40 == 0) {
        // The snapshot may be a little older or newer than the stream.
        const int at = std::clamp(i - 4 + static_cast<int>(market.random() % 7), 0, 299);
        const auto all = levels_of(books[static_cast<std::size_t>(at)]);
        capture.feed("{\"lastUpdateId\":" + std::to_string(last[static_cast<std::size_t>(at)]) +
                     ",\"bids\":" + pairs(all, Side::Bid) + ",\"asks\":" +
                     pairs(all, Side::Offer) + "}\n");
        snapshots_used += capture.trust() == Trust::Trusted;
      }
      const std::size_t n = static_cast<std::size_t>(i);
      if (i > 0 && market.random() % 30 == 0) continue;
      const std::uint64_t before = i == 0 ? 1000 : last[n - 1];
      if (seen > 0) lost += before - seen;
      seen = last[n];
      capture.feed(events[n]);
      if (capture.trust() != Trust::Trusted) continue;
      const Replayer& now = capture.at(capture.entries().size() - 1);
      const auto found = std::find(last.begin(), last.end(), now.report().trusted_through.value());
      CHECK(found != last.end());
      CHECK(same(now.trusted(), books[static_cast<std::size_t>(found - last.begin())]));
    }
    CHECK(capture.report().missing == lost);
  }
  CHECK(snapshots_used > 1000);
}

static void kraken_losses() {
  int caught = 0;
  for (unsigned run = 0; run < 200; ++run) {
    Market market{std::mt19937(run), {}};
    while (market.book.bids().size() < 10 || market.book.offers().size() < 10) market.step();
    market.book.trim(10);
    Capture capture;
    for (int i = 0; i < 300; ++i) {
      const bool snapshot = i == 0 || market.random() % 60 == 0;
      auto changes = snapshot ? levels_of(market.book) : market.step();
      market.book.trim(10);
      if (i > 0 && market.random() % 40 == 0) continue;
      const bool doubted = capture.trust() == Trust::InDoubt;
      const std::size_t gaps = capture.report().gaps.size();
      capture.feed(std::string(R"({"channel":"book","type":")") +
                   (snapshot ? "snapshot" : "update") + R"(","data":[{"symbol":"A/B","bids":)" +
                   levels(changes, Side::Bid) + ",\"asks\":" + levels(changes, Side::Offer) +
                   ",\"checksum\":" + std::to_string(market.book.checksum(1, 8)) + "}]}\n");
      if (doubted && snapshot) CHECK(capture.report().gaps.size() == gaps);
      // Kraken's own checksum is what the engine relies on, so a loss that
      // changed nothing visible is not a fault.
      if (capture.trust() == Trust::Trusted)
        CHECK(same(capture.at(capture.entries().size() - 1).trusted(), market.book));
    }
    for (const Gap& gap : capture.report().gaps) caught += gap.cause == Cause::Checksum;
  }
  CHECK(caught > 500);
}

// Damaged files must never crash the reader or be trusted past the damage.
static void damaged_files() {
  Market market{std::mt19937(7), {}};
  std::string good = coinbase_line(0, true, levels_of(market.book));
  for (std::uint64_t seq = 1; seq < 40; ++seq) good += coinbase_line(seq, false, market.step());
  std::mt19937 random(106);
  for (int run = 0; run < 3000; ++run) {
    std::string text = run % 2 ? good : example();
    for (unsigned n = 1 + random() % 4; n > 0; --n) {
      const std::size_t at = random() % text.size();
      if (random() % 2) text[at] = static_cast<char>(random() % 256);
      else text.erase(at, random() % 60);
    }
    Capture capture;
    for (std::size_t at = 0; at < text.size();) {
      const std::size_t take = 1 + random() % 200;
      capture.feed(std::string_view(text).substr(at, take));
      at += take;
    }
    capture.finish();
    report_json(capture);
    messages_json(capture, 0, 1000);
    history_json(capture, 20, 20);
    if (!capture.entries().empty()) book_json(capture, random() % capture.entries().size(), 10);
    capture.sound();
  }
}

// A hostile file must not take far longer than an honest one of its size.
static void hostile_files() {
  std::string one_message = "seq,action,side,price,size\n1,empty,,,\n";
  std::string many_markets;
  for (int i = 1; i <= 60'000; ++i) {
    one_message += "1,add,bid," + std::to_string(i) + ",1\n";
    many_markets += R"({"e":"depthUpdate","s":"M)" + std::to_string(i) +
                    R"(","U":1,"u":1,"b":[],"a":[]})" "\n";
  }
  const auto start = std::clock();
  Capture rows;
  check_text(rows, one_message);
  CHECK(rows.report().received == 1 && rows.trust() == Trust::Trusted);
  Capture markets;
  check_text(markets, many_markets);
  CHECK(markets.entries().size() == 1 && markets.markets().size() == 100);
  CHECK(static_cast<double>(std::clock() - start) / CLOCKS_PER_SEC < 5);
}

int main() {
  hostile_files();
  decimals();
  complete_example();
  lost_106();
  damage_done();
  market_history();
  csv_rules();
  kraken_published_checksum();
  kraken_bad_snapshot();
  coinbase_connection();
  coinbase_losses();
  binance_losses();
  kraken_losses();
  damaged_files();
  if (failures) std::printf("%d checks failed\n", failures);
  else std::printf("all engine checks passed\n");
  return failures != 0;
}
