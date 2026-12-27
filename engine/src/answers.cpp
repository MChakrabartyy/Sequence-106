// Turns what the engine knows into JSON.
#include "s106/capture.hpp"

#include <algorithm>
#include <cstdio>

namespace s106 {
namespace {

constexpr std::size_t kMaxGaps = 1000;
constexpr std::size_t kMaxShownChanges = 3;

std::string quoted(std::string_view text) {
  std::string out = "\"";
  for (const char c : text) {
    const auto byte = static_cast<unsigned char>(c);
    if (c == '"' || c == '\\') {
      out += '\\';
      out += c;
    } else if (byte < 0x20) {
      char escaped[8];
      std::snprintf(escaped, sizeof escaped, "\\u%04x", byte);
      out += escaped;
    } else {
      out += c;
    }
  }
  return out + '"';
}

// Builds one object or list, looking after the commas.
class Writer {
 public:
  explicit Writer(char open) : close_(open == '{' ? '}' : ']') { text_ += open; }
  void item(const std::string& json) {
    if (text_.size() > 1) text_ += ',';
    text_ += json;
  }
  void raw(const char* key, const std::string& json) { item(quoted(key) + ':' + json); }
  void text(const char* key, std::string_view value) { raw(key, quoted(value)); }
  template <typename Number>
  void number(const char* key, Number value) { raw(key, std::to_string(value)); }
  template <typename Number>
  void number(const char* key, const std::optional<Number>& value) {
    raw(key, value ? std::to_string(*value) : "null");
  }
  std::string done() { return text_ + close_; }

 private:
  std::string text_;
  char close_;
};

const char* format_name(Format format) {
  switch (format) {
    case Format::Coinbase: return "coinbase";
    case Format::Binance: return "binance";
    case Format::Kraken: return "kraken";
    case Format::Csv: return "csv";
    case Format::Unknown: break;
  }
  return "unknown";
}

const char* cause_name(Cause cause) {
  switch (cause) {
    case Cause::Missing: return "missing";
    case Cause::Restart: return "restart";
    case Cause::Checksum: return "checksum";
    case Cause::Impossible: return "impossible";
    case Cause::NoSnapshot: return "no_snapshot";
  }
  return "";
}

const char* outcome_name(Outcome outcome) {
  switch (outcome) {
    case Outcome::Trusted: return "trusted";
    case Outcome::InDoubt: return "in_doubt";
    case Outcome::NoSnapshot: return "no_snapshot";
    case Outcome::Ignored: return "ignored";
  }
  return "";
}

const char* trust_name(Trust trust) {
  if (trust == Trust::Trusted) return "trusted";
  return trust == Trust::InDoubt ? "in_doubt" : "no_snapshot";
}

const char* side_name(Side side) { return side == Side::Bid ? "bid" : "offer"; }

std::string gap_json(const Capture& capture, const Gap& gap) {
  Writer out('{');
  out.text("cause", cause_name(gap.cause));
  if (gap.cause == Cause::Missing) {
    out.number("first", gap.first);
    out.number("last", gap.last);
    out.number("count", gap.last - gap.first + 1);
  }
  out.number("found_at", gap.found_at);
  out.number("found_index", gap.found_index);
  out.number("start_ms", gap.start_ms);
  std::optional<std::uint64_t> repaired_by;
  std::optional<std::int64_t> repaired_ms;
  if (gap.repaired_index) {
    repaired_by = capture.entries()[*gap.repaired_index].message.first;
    repaired_ms = gap.repaired_ms;
  }
  out.number("repaired_by", repaired_by);
  out.number("repaired_index", gap.repaired_index);
  out.number("repaired_ms", repaired_ms);
  return out.done();
}

template <typename Levels>
std::string levels_json(const Levels& levels, std::size_t depth) {
  Writer out('[');
  std::size_t count = 0;
  for (const auto& [price, size] : levels) {
    if (count++ == depth) break;
    out.item("[\"" + format_decimal(price) + "\",\"" + format_decimal(size) + "\"]");
  }
  return out.done();
}

std::string one_book(const Book& book, std::size_t depth) {
  Writer out('{');
  const auto spread = book.spread();
  out.raw("spread", spread ? quoted(format_decimal(*spread)) : "null");
  out.number("bid_levels", book.bids().size());
  out.number("offer_levels", book.offers().size());
  out.raw("bids", levels_json(book.bids(), depth));
  out.raw("offers", levels_json(book.offers(), depth));
  return out.done();
}

std::string message_json(const Capture& capture, std::size_t index) {
  const Entry& entry = capture.entries()[index];
  const Message& message = entry.message;
  Writer out('{');
  out.number("index", index);
  out.number("first", message.first);
  out.number("last", message.last);
  out.number("time_ms", message.time_ms);
  out.text("kind", message.snapshot ? "snapshot" : message.changes.empty() ? "other" : "update");
  out.text("outcome", outcome_name(entry.outcome));
  out.number("change_count", message.changes.size());
  Writer changes('[');
  for (std::size_t i = 0; i < std::min(message.changes.size(), kMaxShownChanges); ++i) {
    const Change& change = message.changes[i];
    Writer one('{');
    one.text("side", side_name(change.side));
    one.text("price", format_decimal(change.price));
    one.text("size", format_decimal(change.size));
    one.raw("absolute", change.absolute ? "true" : "false");
    changes.item(one.done());
  }
  out.raw("changes", changes.done());
  return out.done();
}

}  // namespace

std::string report_json(const Capture& capture) {
  const Report report = capture.report();
  const auto& entries = capture.entries();
  std::int64_t start = 0;
  std::int64_t end = 0;
  if (!entries.empty()) {
    start = entries.front().message.time_ms;
    for (const Entry& entry : entries) end = std::max(end, entry.message.time_ms);
    // A snapshot that came first carries no time of its own.
    for (std::size_t i = 0; start == 0 && i < entries.size(); ++i)
      start = entries[i].message.time_ms;
  }
  const std::int64_t duration = std::max<std::int64_t>(0, end - start);
  // By time when the feed has clocks, and otherwise by message.
  double share = 0;
  if (duration > 0) {
    share = 1 - static_cast<double>(std::min(report.doubt_ms, duration)) /
                    static_cast<double>(duration);
  } else if (report.received > 0) {
    share = 1 - static_cast<double>(report.in_doubt) / static_cast<double>(report.received);
  }

  Writer out('{');
  out.text("format", format_name(capture.format()));
  out.text("market", capture.market());
  Writer markets('[');
  for (const std::string& market : capture.markets()) markets.item(quoted(market));
  out.raw("markets", markets.done());
  out.number("messages", entries.size());
  out.number("received", report.received);
  out.number("missing", report.missing);
  // Binance numbers updates, and one message carries many of them.
  out.text("missing_unit", capture.format() == Format::Binance ? "updates" : "messages");
  out.raw("counts_missing", capture.format() == Format::Kraken ? "false" : "true");
  out.number("ignored", report.ignored);
  out.number("in_doubt", report.in_doubt);
  char percent[32];
  std::snprintf(percent, sizeof percent, "%.6f", share);
  out.raw("trusted_share", percent);
  out.text("share_of", duration > 0 ? "time" : "messages");
  out.number("start_ms", start);
  out.number("end_ms", end);
  out.number("duration_ms", duration);
  out.number("doubt_ms", report.doubt_ms);
  out.number("longest_doubt_ms", report.longest_doubt_ms);
  out.number("trusted_through", report.trusted_through);
  out.text("ends", trust_name(capture.trust()));
  out.number("unreadable", capture.unreadable());
  if (capture.unreadable() > 0) {
    out.number("first_unreadable_line", capture.first_unreadable_line());
    out.text("first_problem", capture.first_problem());
  }
  out.number("gap_count", report.gaps.size());
  Writer gaps('[');
  for (std::size_t i = 0; i < std::min(report.gaps.size(), kMaxGaps); ++i)
    gaps.item(gap_json(capture, report.gaps[i]));
  out.raw("gaps", gaps.done());
  return out.done();
}

std::string messages_json(const Capture& capture, std::size_t from, std::size_t count) {
  Writer out('[');
  const std::size_t total = capture.entries().size();
  from = std::min(from, total);
  const std::size_t end = from + std::min(count, total - from);
  for (std::size_t i = from; i < end; ++i) out.item(message_json(capture, i));
  return out.done();
}

std::string book_json(Capture& capture, std::size_t index, std::size_t depth) {
  if (index >= capture.entries().size()) return "null";
  const Replayer& replay = capture.at(index);
  const bool trusted = replay.trust() == Trust::Trusted;
  Writer out('{');
  out.raw("message", message_json(capture, index));
  out.raw("trusted", trusted ? "true" : "false");
  // What a reader that ignored every problem would show.
  out.raw("book", one_book(replay.assumed(), depth));
  // Where the book stood when it could last be vouched for.
  out.raw("last_trusted_book",
          trusted || replay.trust() == Trust::NoSnapshot ? "null"
                                                         : one_book(replay.trusted(), depth));
  out.number("trusted_through", replay.report().trusted_through);
  return out.done();
}

std::string find_json(const Capture& capture, std::uint64_t number) {
  const auto& entries = capture.entries();
  std::optional<std::size_t> found;
  std::size_t matches = 0;
  for (std::size_t i = 0; i < entries.size(); ++i) {
    const Message& message = entries[i].message;
    if (message.out_of_band || entries[i].outcome == Outcome::Ignored) continue;
    if (number < message.first || number > message.last) continue;
    if (!found) found = i;
    ++matches;
  }
  Writer out('{');
  out.number("index", found);
  out.number("matches", matches);
  if (!found) {
    for (const Gap& gap : capture.report().gaps) {
      if (gap.cause != Cause::Missing || number < gap.first || number > gap.last) continue;
      out.raw("gap", gap_json(capture, gap));
      break;
    }
  }
  return out.done();
}

}  // namespace s106
