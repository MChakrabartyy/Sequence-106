#include "s106/capture.hpp"

#include "yyjson.h"

#include <algorithm>
#include <charconv>
#include <cstdlib>

namespace s106 {
namespace {

// Numbers above this are not exact in JavaScript, and no feed comes near it.
constexpr std::uint64_t kMaxNumber = 9'007'199'254'740'991;
constexpr std::size_t kMaxMarkets = 100;

std::string_view text_of(yyjson_val* value) {
  if (yyjson_is_str(value)) return {yyjson_get_str(value), yyjson_get_len(value)};
  if (yyjson_is_raw(value)) return {yyjson_get_raw(value), yyjson_get_len(value)};
  return {};
}

std::string_view text_at(yyjson_val* object, const char* key) {
  return text_of(yyjson_obj_get(object, key));
}

template <typename Number>
std::optional<Number> parse_integer(std::string_view text) {
  Number value{};
  const auto [end, error] = std::from_chars(text.data(), text.data() + text.size(), value);
  if (error != std::errc{} || end != text.data() + text.size()) return std::nullopt;
  return value;
}

std::optional<std::uint64_t> number_at(yyjson_val* object, const char* key) {
  const auto value = parse_integer<std::uint64_t>(text_at(object, key));
  return value && *value <= kMaxNumber ? value : std::nullopt;
}

// JSON may write a small size as 1e-8. The digits are moved, never rounded.
std::optional<std::int64_t> parse_json_decimal(std::string_view text) {
  const auto mark = text.find_first_of("eE");
  if (mark == std::string_view::npos) return parse_decimal(text);
  std::string_view power_text = text.substr(mark + 1);
  if (!power_text.empty() && power_text[0] == '+') power_text.remove_prefix(1);
  const auto power = parse_integer<int>(power_text);
  if (!power || *power < -40 || *power > 40) return std::nullopt;

  std::string digits(text.substr(0, mark));
  std::string sign;
  if (!digits.empty() && digits[0] == '-') {
    sign = "-";
    digits.erase(0, 1);
  }
  auto point = digits.find('.');
  if (point == std::string::npos) point = digits.size();
  else digits.erase(point, 1);
  int whole = static_cast<int>(point) + *power;
  if (whole < 0) {
    digits.insert(0, static_cast<std::size_t>(-whole), '0');
    whole = 0;
  }
  if (static_cast<std::size_t>(whole) > digits.size())
    digits.append(static_cast<std::size_t>(whole) - digits.size(), '0');
  digits.insert(static_cast<std::size_t>(whole), ".");
  return parse_decimal(sign + digits);
}

// "2026-12-24T21:54:07.451841Z" to milliseconds since 1970.
std::optional<std::int64_t> parse_time(std::string_view text) {
  if (text.size() < 20 || text[4] != '-' || text[7] != '-' || text[10] != 'T' ||
      text[13] != ':' || text[16] != ':' || text.back() != 'Z')
    return std::nullopt;
  const auto year = parse_integer<int>(text.substr(0, 4));
  const auto month = parse_integer<unsigned>(text.substr(5, 2));
  const auto day = parse_integer<unsigned>(text.substr(8, 2));
  const auto hour = parse_integer<int>(text.substr(11, 2));
  const auto minute = parse_integer<int>(text.substr(14, 2));
  const auto second = parse_integer<int>(text.substr(17, 2));
  if (!year || !month || !day || !hour || !minute || !second) return std::nullopt;
  if (*month < 1 || *month > 12 || *day < 1 || *day > 31) return std::nullopt;
  int ms = 0;
  int digits = 0;
  if (text[19] == '.') {
    for (const char c : text.substr(20, text.size() - 21)) {
      if (c < '0' || c > '9') return std::nullopt;
      if (digits < 3) ms = ms * 10 + (c - '0');
      ++digits;
    }
  } else if (text.size() != 20) {
    return std::nullopt;
  }
  for (; digits < 3; ++digits) ms *= 10;

  // Days since 1970 in the Gregorian calendar, counting years from March.
  const int y = *year - (*month <= 2 ? 1 : 0);
  const int era = y / 400;
  const unsigned year_of_era = static_cast<unsigned>(y - era * 400);
  const unsigned day_of_year = (153 * (*month + (*month > 2 ? -3u : 9u)) + 2) / 5 + *day - 1;
  const unsigned day_of_era = year_of_era * 365 + year_of_era / 4 - year_of_era / 100 + day_of_year;
  const std::int64_t days = std::int64_t{era} * 146097 + day_of_era - 719468;
  return ((days * 24 + *hour) * 60 + *minute) * 60'000 + *second * 1000 + ms;
}

std::optional<Side> parse_side(std::string_view text) {
  if (text == "bid" || text == "buy") return Side::Bid;
  if (text == "offer" || text == "ask" || text == "sell") return Side::Offer;
  return std::nullopt;
}

// Reads [["100.01","2"], ...], the shape Binance uses.
bool read_pairs(yyjson_val* list, Side side, std::vector<Change>& changes) {
  if (!yyjson_is_arr(list)) return false;
  std::size_t index, count;
  yyjson_val* pair;
  yyjson_arr_foreach(list, index, count, pair) {
    const auto price = parse_json_decimal(text_of(yyjson_arr_get(pair, 0)));
    const auto size = parse_json_decimal(text_of(yyjson_arr_get(pair, 1)));
    if (!price || !size || *size < 0) return false;
    changes.push_back({side, true, *price, *size});
  }
  return true;
}

// Reads [{"price":100.01,"qty":2}, ...], the shape Kraken uses.
bool read_levels(yyjson_val* list, Side side, std::vector<Change>& changes) {
  if (!yyjson_is_arr(list)) return false;
  std::size_t index, count;
  yyjson_val* level;
  yyjson_arr_foreach(list, index, count, level) {
    const auto price = parse_json_decimal(text_at(level, "price"));
    const auto size = parse_json_decimal(text_at(level, "qty"));
    if (!price || !size || *size < 0) return false;
    changes.push_back({side, true, *price, *size});
  }
  return true;
}

int decimals_used(std::int64_t value) {
  int decimals = kScaleDigits;
  while (decimals > 0 && value % 10 == 0) {
    value /= 10;
    --decimals;
  }
  return decimals;
}

std::string_view trimmed(std::string_view text) {
  while (!text.empty() && (text.front() == ' ' || text.front() == '\t')) text.remove_prefix(1);
  while (!text.empty() && (text.back() == ' ' || text.back() == '\t' || text.back() == '\r'))
    text.remove_suffix(1);
  return text;
}

std::vector<std::string_view> split(std::string_view line) {
  std::vector<std::string_view> cells;
  while (true) {
    const auto comma = line.find(',');
    cells.push_back(trimmed(line.substr(0, comma)));
    if (comma == std::string_view::npos) return cells;
    line.remove_prefix(comma + 1);
  }
}

}  // namespace

void Capture::feed(std::string_view bytes) {
  text_.append(bytes);
  while (true) {
    const auto end = text_.find('\n', line_start_);
    if (end == std::string::npos) return;
    read_line(line_start_, end - line_start_);
    line_start_ = end + 1;
  }
}

void Capture::finish() {
  if (line_start_ < text_.size()) {
    read_line(line_start_, text_.size() - line_start_);
    line_start_ = text_.size();
  }
  flush_csv();
}

void Capture::read_line(std::size_t offset, std::size_t length) {
  ++line_number_;
  if (line_number_ == 1 && std::string_view(text_).substr(0, 3) == "\xEF\xBB\xBF") {
    offset += 3;
    length -= 3;
  }
  const std::string_view line = trimmed(std::string_view(text_).substr(offset, length));
  if (line.empty()) return;
  const auto start = static_cast<std::size_t>(line.data() - text_.data());
  const std::size_t unreadable = unreadable_;
  if (line.front() == '{') {
    read_json(line, start);
  } else {
    read_csv(line, start);
  }
  // Elsewhere a number that was not read shows up as a gap. Kraken has none, so
  // any line that could not be read may be a change that nothing else reveals.
  if (format_ == Format::Kraken && unreadable_ > unreadable) add_damaged(line, start);
}

void Capture::reject(const char* problem) {
  if (unreadable_++ > 0) return;
  first_unreadable_line_ = line_number_;
  first_problem_ = problem;
}

bool Capture::claim(Format format) {
  if (format_ == Format::Unknown) format_ = format;
  if (format_ == format) return true;
  reject("This line is in a different format from the rest of the file.");
  return false;
}

bool Capture::chosen(std::string_view market) {
  // The list only helps a person choose, so a file naming thousands is cut short.
  if (markets_.size() < kMaxMarkets &&
      std::find(markets_.begin(), markets_.end(), market) == markets_.end())
    markets_.emplace_back(market);
  if (market_.empty()) market_ = market;
  return market_ == market;
}

void Capture::add(Message message, std::size_t offset, std::size_t length,
                  std::size_t folded_from) {
  Entry entry{std::move(message), offset, length, folded_from, Outcome::NoSnapshot};
  entry.outcome = live_.push(entry.message);
  entries_.push_back(std::move(entry));
}

void Capture::set_time(Message& message, std::optional<std::int64_t> time) const {
  message.time_ms = time.value_or(now());
  message.timed = time.has_value();
}

void Capture::add_damaged(std::string_view line, std::size_t offset) {
  Message message;
  message.first = message.last = entries_.size() + 1;
  message.time_ms = now();
  message.timed = false;
  message.damaged = true;
  add(std::move(message), line, offset);
}

void Capture::read_json(std::string_view line, std::size_t offset) {
  yyjson_read_err error;
  yyjson_doc* doc = yyjson_read_opts(const_cast<char*>(line.data()), line.size(),
                                     YYJSON_READ_NUMBER_AS_RAW, nullptr, &error);
  // Running out of memory stops the engine, and is never blamed on the file.
  if (!doc && error.code == YYJSON_READ_ERROR_MEMORY_ALLOCATION) std::abort();
  if (!doc) return reject("This line is not complete JSON.");
  yyjson_val* root = yyjson_doc_get_root(doc);
  if (yyjson_obj_get(root, "sequence_num")) {
    if (claim(Format::Coinbase)) read_coinbase(root, line, offset);
  } else if (yyjson_obj_get(root, "lastUpdateId") || yyjson_obj_get(root, "stream") ||
             yyjson_obj_get(root, "e")) {
    if (claim(Format::Binance)) read_binance(root, line, offset);
  } else if (text_at(root, "channel") == "book") {
    if (claim(Format::Kraken)) read_kraken(root, line, offset);
  } else if (!yyjson_obj_get(root, "channel") && !yyjson_obj_get(root, "method") &&
             !yyjson_obj_get(root, "result") && !yyjson_obj_get(root, "type")) {
    // Heartbeats, status lines and replies to subscriptions are passed over.
    reject("This line is not from a feed Sequence 106 knows.");
  }
  yyjson_doc_free(doc);
}

// Returns what could not be read, if anything. An empty answer would otherwise
// look the same as a message that changes nothing.
const char* Capture::read_events(yyjson_val* root, Message& message) {
  const auto channel = text_at(root, "channel");
  if (channel.empty()) return "This message names no channel.";
  if (channel != "l2_data") return nullptr;
  yyjson_val* events = yyjson_obj_get(root, "events");
  if (!yyjson_is_arr(events)) return "This book message has no events.";
  std::size_t index, count;
  yyjson_val* event;
  yyjson_arr_foreach(events, index, count, event) {
    const auto market = text_at(event, "product_id");
    if (market.empty()) return "This book message names no market.";
    if (!chosen(market)) continue;
    const auto type = text_at(event, "type");
    if (type != "snapshot" && type != "update")
      return "This book message is neither a snapshot nor an update.";
    if (type == "snapshot") {
      message.snapshot = true;
      message.changes.clear();
    }
    yyjson_val* updates = yyjson_obj_get(event, "updates");
    if (!yyjson_is_arr(updates)) return "This book message has no price levels.";
    std::size_t update_index, update_count;
    yyjson_val* update;
    yyjson_arr_foreach(updates, update_index, update_count, update) {
      const auto side = parse_side(text_at(update, "side"));
      const auto price = parse_json_decimal(text_at(update, "price_level"));
      const auto size = parse_json_decimal(text_at(update, "new_quantity"));
      if (!side || !price || !size || *size < 0)
        return "A price level could not be read exactly.";
      message.changes.push_back({*side, true, *price, *size});
    }
  }
  return nullptr;
}

void Capture::read_coinbase(yyjson_val* root, std::string_view line, std::size_t offset) {
  const auto number = number_at(root, "sequence_num");
  if (!number) return reject("sequence_num is not a whole number.");
  Message message;
  message.first = message.last = *number;
  set_time(message, parse_time(text_at(root, "timestamp")));

  // Every channel on the connection shares one numbering, so a message for
  // another channel or market still counts, with nothing to apply.
  if (const char* problem = read_events(root, message)) {
    reject(problem);
    message.damaged = true;
  }

  // Numbering starts again on a new connection.
  if (!entries_.empty()) {
    const std::uint64_t before = entries_.back().message.last;
    message.restart = *number <= before && (*number == 0 || message.snapshot);
  }
  add(std::move(message), line, offset);
}

void Capture::read_binance(yyjson_val* root, std::string_view line, std::size_t offset) {
  if (yyjson_val* wrapped = yyjson_obj_get(root, "data")) root = wrapped;
  Message message;
  message.time_ms = now();
  message.timed = false;

  if (const auto snapshot_at = number_at(root, "lastUpdateId")) {
    const auto symbol = text_at(root, "symbol");
    if (!symbol.empty() && !chosen(symbol)) return;
    message.snapshot = message.out_of_band = true;
    message.first = message.last = *snapshot_at;
    if (!read_pairs(yyjson_obj_get(root, "bids"), Side::Bid, message.changes) ||
        !read_pairs(yyjson_obj_get(root, "asks"), Side::Offer, message.changes))
      return reject("A price level could not be read exactly.");

    // The snapshot usually arrives after events that are newer than it. Those
    // events are put back on top, as Binance's own instructions say to.
    std::size_t first = updates_.size();
    bool usable = true;
    while (usable && first > 0 && entries_[updates_[first - 1].index].message.last > *snapshot_at) {
      --first;
      usable = ++updates_[first].replays <= kMaxReplays;
    }
    // Past that the snapshot is left as old as it is, and the book passes it over.
    if (!usable) first = updates_.size();
    const std::size_t from = first < updates_.size() ? updates_[first].index : entries_.size();
    for (std::size_t i = first; i < updates_.size(); ++i) {
      const Message& event = entries_[updates_[i].index].message;
      if (event.last <= message.last) continue;
      if (event.first > message.last + 1) break;
      message.changes.insert(message.changes.end(), event.changes.begin(), event.changes.end());
      message.last = event.last;
      // With an unreadable event on top, this is no book to start again from.
      message.damaged = message.damaged || event.damaged;
    }
    return add(std::move(message), offset, line.size(), from);
  }

  if (text_at(root, "e").empty()) return reject("This message does not say what it is.");
  if (text_at(root, "e") != "depthUpdate") return;
  if (text_at(root, "s").empty()) return reject("This book message names no market.");
  if (!chosen(text_at(root, "s"))) return;
  const auto first = number_at(root, "U");
  const auto last = number_at(root, "u");
  if (!first || !last || *first > *last) return reject("The update IDs could not be read.");
  message.first = *first;
  message.last = *last;
  set_time(message, parse_integer<std::int64_t>(text_at(root, "E")));
  if (!read_pairs(yyjson_obj_get(root, "b"), Side::Bid, message.changes) ||
      !read_pairs(yyjson_obj_get(root, "a"), Side::Offer, message.changes)) {
    reject("A price level could not be read exactly.");
    message.damaged = true;
  }
  updates_.push_back({entries_.size()});
  add(std::move(message), line, offset);
}

void Capture::read_kraken(yyjson_val* root, std::string_view line, std::size_t offset) {
  yyjson_val* list = yyjson_obj_get(root, "data");
  if (yyjson_arr_size(list) != 1) return reject("This book message does not hold one book.");
  yyjson_val* data = yyjson_arr_get_first(list);
  if (text_at(data, "symbol").empty()) return reject("This book message names no market.");
  if (!chosen(text_at(data, "symbol"))) return;
  if (text_at(root, "type") != "snapshot" && text_at(root, "type") != "update")
    return reject("This book message is neither a snapshot nor an update.");

  Message message;
  // Kraken sends no numbers, so messages are counted as they are read.
  message.first = message.last = entries_.size() + 1;
  set_time(message, parse_time(text_at(data, "timestamp")));
  message.snapshot = text_at(root, "type") == "snapshot";
  message.restart = message.snapshot && !entries_.empty();
  if (!read_levels(yyjson_obj_get(data, "bids"), Side::Bid, message.changes) ||
      !read_levels(yyjson_obj_get(data, "asks"), Side::Offer, message.changes))
    return reject("A price level could not be read exactly.");
  const auto expected = number_at(data, "checksum");
  if (!expected || *expected > 0xFFFFFFFFu) return reject("This book message has no checksum.");

  if (message.snapshot) {
    // The subscription's depth and the market's precision are not in the book
    // messages. The depth is the smallest Kraken offers that fits the snapshot,
    // and the precision is whichever one makes the first checksum agree.
    Book book;
    int price_decimals = 0;
    int size_decimals = 0;
    for (const Change& change : message.changes) {
      book.apply(change);
      price_decimals = std::max(price_decimals, decimals_used(change.price));
      size_decimals = std::max(size_decimals, decimals_used(change.size));
    }
    const std::size_t levels = std::max(book.bids().size(), book.offers().size());
    kraken_depth_ = 1000;
    for (const std::size_t depth : {500u, 100u, 25u, 10u})
      if (levels <= depth) kraken_depth_ = depth;
    kraken_price_decimals_ = price_decimals;
    kraken_size_decimals_ = size_decimals;
    for (int p = price_decimals; p <= kScaleDigits; ++p) {
      for (int s = size_decimals; s <= kScaleDigits; ++s) {
        if (book.checksum(p, s) != *expected) continue;
        kraken_price_decimals_ = p;
        kraken_size_decimals_ = s;
        p = kScaleDigits;
        break;
      }
    }
  }
  message.depth = kraken_depth_;
  message.checksum = Checksum{static_cast<std::uint32_t>(*expected), kraken_price_decimals_,
                              kraken_size_decimals_};
  add(std::move(message), line, offset);
}

void Capture::read_csv(std::string_view line, std::size_t offset) {
  const auto cells = split(line);
  if (format_ == Format::Unknown) {
    Columns found;
    for (std::size_t i = 0; i < cells.size(); ++i) {
      const int at = static_cast<int>(i);
      if (cells[i] == "seq") found.seq = at;
      if (cells[i] == "time_ms") found.time = at;
      if (cells[i] == "action") found.action = at;
      if (cells[i] == "side") found.side = at;
      if (cells[i] == "price") found.price = at;
      if (cells[i] == "size") found.size = at;
    }
    if (found.seq < 0 || found.action < 0 || found.side < 0 || found.price < 0 || found.size < 0)
      return reject("The first line must name the columns seq, action, side, price and size.");
    format_ = Format::Csv;
    columns_ = found;
    header_length_ = offset + line.size();
    markets_ = {"CSV"};
    if (market_.empty()) market_ = "CSV";
    return;
  }
  if (!claim(Format::Csv)) return;

  const auto cell = [&](int column) {
    return column >= 0 && static_cast<std::size_t>(column) < cells.size()
               ? cells[static_cast<std::size_t>(column)]
               : std::string_view{};
  };
  const auto number = parse_integer<std::uint64_t>(cell(columns_.seq));
  if (!number || *number > kMaxNumber) {
    // It may be a row of the message before it or of the one after.
    if (pending_) pending_->message.damaged = true;
    next_damaged_ = true;
    return reject("seq is not a whole number.");
  }
  const auto action = cell(columns_.action);

  std::optional<Change> change;
  const char* problem = nullptr;
  if (action != "empty") {
    const bool absolute = action == "set" || action == "snapshot";
    const bool removes = action == "cancel" || action == "fill";
    const auto side = parse_side(cell(columns_.side));
    const auto price = parse_decimal(cell(columns_.price));
    const auto size = parse_decimal(cell(columns_.size));
    if (!absolute && !removes && action != "add")
      problem = "action must be add, cancel, fill, set, snapshot or empty.";
    else if (!side)
      problem = "side must be bid or offer.";
    else if (!price || !size || *size < 0)
      problem = "The price or size could not be read exactly.";
    else
      change = Change{*side, absolute, *price, removes ? -*size : *size};
  }
  if (problem) reject(problem);

  // Rows that share a number are one message. The same row twice is a repeat.
  const bool same_number = pending_ && pending_->message.last == *number;
  if (same_number) {
    const std::size_t times = pending_rows_[std::string(line)]++;
    if (times > 0) {
      // Saying a level of a snapshot twice changes nothing. Any other row that comes
      // again belongs to a copy of the message, and more of the message may follow.
      if (action == "snapshot" || action == "empty") return;
      if (repeats_.size() < times) {
        Entry copy;
        copy.message.first = copy.message.last = *number;
        copy.message.time_ms = pending_->message.time_ms;
        copy.message.timed = pending_->message.timed;
        copy.offset = offset;
        repeats_.push_back(std::move(copy));
      }
      Entry& copy = repeats_[times - 1];
      copy.length = offset + line.size() - copy.offset;
      if (change) copy.message.changes.push_back(*change);
      return;
    }
  } else {
    flush_csv();
    pending_rows_[std::string(line)] = 1;
    pending_.emplace();
    pending_->offset = offset;
    pending_->message.first = pending_->message.last = *number;
    set_time(pending_->message, parse_integer<std::int64_t>(cell(columns_.time)));
    pending_->message.damaged = next_damaged_;
    next_damaged_ = false;
  }
  if (problem) pending_->message.damaged = true;
  pending_->length = offset + line.size() - pending_->offset;
  if (action == "empty" || action == "snapshot") pending_->message.snapshot = true;
  if (change) pending_->message.changes.push_back(*change);
}

void Capture::flush_csv() {
  if (!pending_) return;
  Entry entry = std::move(*pending_);
  pending_.reset();
  // Not clear(), which takes as long as the largest message so far every time.
  std::unordered_map<std::string, std::size_t>().swap(pending_rows_);
  Message& message = entry.message;
  message.restart =
      message.snapshot && !entries_.empty() && message.last <= entries_.back().message.last;
  add(std::move(entry.message), entry.offset, entry.length, entries_.size());
  for (Entry& copy : repeats_)
    add(std::move(copy.message), copy.offset, copy.length, entries_.size());
  repeats_.clear();
}

const Replayer& Capture::at(std::size_t index) {
  index = std::min(index, entries_.size() - 1);
  if (!cursor_ || cursor_next_ > index + 1) {
    cursor_ = std::make_unique<Replayer>();
    cursor_next_ = 0;
  }
  while (cursor_next_ <= index) cursor_->push(entries_[cursor_next_++].message);
  return *cursor_;
}

std::string Capture::sound() const {
  std::vector<bool> keep(entries_.size());
  // From the end, so each entry knows whether a later snapshot needed it.
  std::size_t needed_from = entries_.size();
  for (std::size_t i = entries_.size(); i-- > 0;) {
    const bool trusted = entries_[i].outcome == Outcome::Trusted;
    keep[i] = trusted || (i >= needed_from && !entries_[i].message.out_of_band);
    if (trusted) needed_from = std::min(needed_from, entries_[i].folded_from);
  }
  std::string text = text_.substr(0, header_length_);
  if (header_length_ > 0) text += '\n';
  for (std::size_t i = 0; i < entries_.size(); ++i) {
    if (!keep[i]) continue;
    text.append(text_, entries_[i].offset, entries_[i].length);
    text += '\n';
  }
  return text;
}

}  // namespace s106
