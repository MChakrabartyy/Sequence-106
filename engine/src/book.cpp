#include "s106/book.hpp"

#include <algorithm>
#include <cstdlib>
#include <array>
#include <iterator>

namespace s106 {
namespace {

constexpr std::int64_t kScale = 100'000'000;
constexpr std::size_t kChecksumLevels = 10;

template <typename Levels>
bool change_level(Levels& levels, const Change& change, std::vector<Before>* undo) {
  const auto level = levels.find(change.price);
  const std::int64_t before = level == levels.end() ? 0 : level->second;
  std::int64_t after = change.size;
  if (!change.absolute && __builtin_add_overflow(before, change.size, &after)) return false;
  if (after < 0) return false;
  if (after == before) return true;
  if (undo) undo->push_back({change.side, change.price, before});
  if (after == 0) {
    levels.erase(level);
  } else if (level != levels.end()) {
    level->second = after;
  } else {
    levels.emplace(change.price, after);
  }
  return true;
}

template <typename Levels>
void keep_best(Levels& levels, std::size_t depth, Side side, std::vector<Before>* undo) {
  while (levels.size() > depth) {
    const auto worst = std::prev(levels.end());
    if (undo) undo->push_back({side, worst->first, worst->second});
    levels.erase(worst);
  }
}

std::int64_t drop_decimals(std::int64_t value, int decimals) {
  for (int i = decimals; i < kScaleDigits; ++i) value /= 10;
  return value;
}

template <typename Levels>
void append_digits(std::string& digits, const Levels& levels, int price_decimals,
                   int size_decimals) {
  std::size_t count = 0;
  for (const auto& [price, size] : levels) {
    if (count++ == kChecksumLevels) break;
    digits += std::to_string(drop_decimals(price, price_decimals));
    digits += std::to_string(drop_decimals(size, size_decimals));
  }
}

constexpr std::array<std::uint32_t, 256> make_crc_table() {
  std::array<std::uint32_t, 256> table{};
  for (std::uint32_t byte = 0; byte < 256; ++byte) {
    std::uint32_t crc = byte;
    for (int bit = 0; bit < 8; ++bit) crc = (crc >> 1) ^ ((crc & 1u) ? 0xEDB88320u : 0u);
    table[byte] = crc;
  }
  return table;
}

constexpr auto kCrcTable = make_crc_table();

std::uint32_t crc32(const std::string& bytes) {
  std::uint32_t crc = 0xFFFFFFFFu;
  for (const unsigned char byte : bytes) crc = (crc >> 8) ^ kCrcTable[(crc ^ byte) & 0xFFu];
  return ~crc;
}

}  // namespace

std::optional<std::int64_t> parse_decimal(std::string_view text) {
  std::size_t at = 0;
  const bool negative = !text.empty() && text[0] == '-';
  if (negative) ++at;
  std::int64_t value = 0;
  int decimals = 0;
  bool digits = false;
  bool point = false;
  for (; at < text.size(); ++at) {
    const char c = text[at];
    if (c == '.' && !point) {
      point = true;
      continue;
    }
    if (c < '0' || c > '9') return std::nullopt;
    digits = true;
    if (point && decimals == kScaleDigits) {
      if (c != '0') return std::nullopt;
      continue;
    }
    if (point) ++decimals;
    if (__builtin_mul_overflow(value, std::int64_t{10}, &value)) return std::nullopt;
    if (__builtin_add_overflow(value, std::int64_t{c - '0'}, &value)) return std::nullopt;
  }
  if (!digits) return std::nullopt;
  for (; decimals < kScaleDigits; ++decimals) {
    if (__builtin_mul_overflow(value, std::int64_t{10}, &value)) return std::nullopt;
  }
  return negative ? -value : value;
}

std::string format_decimal(std::int64_t value) {
  const bool negative = value < 0;
  const std::uint64_t size = negative ? 0 - static_cast<std::uint64_t>(value)
                                      : static_cast<std::uint64_t>(value);
  std::string text = std::to_string(size / kScale);
  std::string fraction = std::to_string(size % kScale);
  fraction.insert(0, kScaleDigits - fraction.size(), '0');
  while (!fraction.empty() && fraction.back() == '0') fraction.pop_back();
  if (!fraction.empty()) text += "." + fraction;
  return negative ? "-" + text : text;
}

bool Book::apply(const Change& change, std::vector<Before>* undo) {
  return change.side == Side::Bid ? change_level(bids_, change, undo)
                                  : change_level(offers_, change, undo);
}

void Book::trim(std::size_t depth, std::vector<Before>* undo) {
  if (depth == 0) return;
  keep_best(bids_, depth, Side::Bid, undo);
  keep_best(offers_, depth, Side::Offer, undo);
}

void Book::roll_back(const std::vector<Before>& undo) {
  for (auto before = undo.rbegin(); before != undo.rend(); ++before)
    apply({before->side, true, before->price, before->size});
}

void Book::clear() {
  bids_.clear();
  offers_.clear();
}

std::uint32_t Book::checksum(int price_decimals, int size_decimals) const {
  std::string digits;
  append_digits(digits, offers_, price_decimals, size_decimals);
  append_digits(digits, bids_, price_decimals, size_decimals);
  return crc32(digits);
}

std::optional<std::int64_t> Book::spread() const {
  if (bids_.empty() || offers_.empty()) return std::nullopt;
  return offers_.begin()->first - bids_.begin()->first;
}

Outcome Replayer::outcome() const {
  if (trust_ == Trust::Trusted) return Outcome::Trusted;
  return trust_ == Trust::InDoubt ? Outcome::InDoubt : Outcome::NoSnapshot;
}

// Records the gap and stops trusting the book. A gap found while the book is
// already in doubt is listed too, but does not restart the clock.
void Replayer::doubt(Gap gap) {
  gap.found_index = next_index_;
  gap.start_ms = last_trusted_ms_;
  report_.gaps.push_back(gap);
  if (trust_ != Trust::Trusted) return;
  assumed_ = trusted_;
  trust_ = Trust::InDoubt;
  doubt_since_ms_ = last_trusted_ms_;
}

void Replayer::doubt(Cause cause, std::uint64_t found_at) {
  Gap gap;
  gap.cause = cause;
  gap.found_at = found_at;
  doubt(gap);
}

void Replayer::add_doubt(Report& report, std::int64_t lasted) {
  lasted = std::max<std::int64_t>(0, lasted);
  report.doubt_ms += lasted;
  report.longest_doubt_ms = std::max(report.longest_doubt_ms, lasted);
}

namespace {

template <typename Levels>
void compare_side(const Levels& assumed, const Levels& real, Damage& damage) {
  constexpr std::size_t kLevels = 10;
  const auto better = real.key_comp();
  auto mine = assumed.begin();
  auto theirs = real.begin();
  std::size_t seen = 0;
  // Past the end of a short real book, every further level is an extra one.
  while (seen < kLevels && (theirs != real.end() || mine != assumed.end())) {
    const bool extra = theirs == real.end() || (mine != assumed.end() && better(mine->first, theirs->first));
    const bool absent = !extra && (mine == assumed.end() || better(theirs->first, mine->first));
    ++damage.compared;
    if (extra || absent || mine->second != theirs->second) ++damage.wrong;
    if (!absent) ++mine;
    if (!extra) ++theirs;
    if (!extra || theirs == real.end()) ++seen;
  }
  if (!assumed.empty() && !real.empty())
    damage.price = std::max(damage.price, std::abs(assumed.begin()->first - real.begin()->first));
}

}  // namespace

Damage damage(const Book& assumed, const Book& real) {
  Damage found;
  compare_side(assumed.bids(), real.bids(), found);
  compare_side(assumed.offers(), real.offers(), found);
  return found;
}

void Replayer::repair(const Message& message) {
  // With no snapshot before it, there was no book to be wrong about.
  if (trust_ == Trust::InDoubt) doubted_ = std::move(assumed_);
  if (trust_ != Trust::Trusted) add_doubt(report_, message.time_ms - doubt_since_ms_);
  trusted_.clear();
  assumed_.clear();
  trust_ = Trust::Trusted;
  for (auto gap = report_.gaps.rbegin(); gap != report_.gaps.rend(); ++gap) {
    if (gap->repaired_index) break;
    gap->repaired_index = next_index_;
    gap->repaired_ms = message.time_ms;
  }
  last_snapshot_index_ = next_index_;
  last_snapshot_ms_ = message.time_ms;
}

Report Replayer::report() const {
  Report report = report_;
  if (trust_ != Trust::Trusted) add_doubt(report, now_ms_ - doubt_since_ms_);
  return report;
}

namespace {

// Why a message cannot be used as a new starting book, if it cannot.
std::optional<Cause> fault_in(const Message& message) {
  if (message.damaged) return Cause::Unreadable;
  if (!message.snapshot) return std::nullopt;
  Book book;
  for (const Change& change : message.changes)
    if (!book.apply(change)) return Cause::Impossible;
  book.trim(message.depth);
  if (message.checksum && book.checksum(message.checksum->price_decimals,
                                        message.checksum->size_decimals) != message.checksum->value)
    return Cause::Checksum;
  return std::nullopt;
}

}  // namespace

Outcome Replayer::push(const Message& message) {
  // Settled first, so a bad snapshot never replaces the last book worth trusting.
  const auto fault = fault_in(message);
  const bool first_message = next_index_ == 0;
  now_ms_ = std::max(now_ms_, message.time_ms);
  if (!message.out_of_band) ++report_.received;
  if (message.timed && !clock_started_) {
    // Whatever came first without a time is taken to have come just now.
    clock_started_ = true;
    last_trusted_ms_ = doubt_since_ms_ = last_snapshot_ms_ = message.time_ms;
    for (Gap& gap : report_.gaps) {
      gap.start_ms = message.time_ms;
      if (gap.repaired_ms) gap.repaired_ms = message.time_ms;
    }
  }

  if (message.restart) {
    // Without numbers, a new snapshot asked for after a mismatch looks like a new
    // connection. It ends that gap, and is not a second one.
    if (!fault && (!message.checksum || trust_ == Trust::Trusted))
      doubt(Cause::Restart, message.first);
    last_seen_.reset();
    book_at_.reset();
  } else if (first_message && !message.snapshot && !fault) {
    doubt(Cause::NoSnapshot, message.first);
  }

  // An old number was seen before, or came too late to use. A snapshot fetched
  // beside the stream can be older than the book, and then it is no use either.
  // An in-stream snapshot always counts: its numbering may have started again.
  // Two fetched snapshots can also arrive in the wrong order, ahead of the stream.
  bool old = false;
  if (message.out_of_band)
    old = (last_seen_ && message.last < *last_seen_) ||
          (trust_ == Trust::Trusted && book_at_ && message.last < *book_at_);
  else if (!message.snapshot)
    old = last_seen_ && message.last <= *last_seen_;
  if (old) {
    ++next_index_;
    if (!message.out_of_band) ++report_.ignored;
    return Outcome::Ignored;
  }

  if (!message.out_of_band) {
    const auto before = last_seen_ ? last_seen_ : book_at_;
    if (before && message.first > *before + 1) {
      report_.missing += message.first - 1 - *before;
      Gap gap;
      gap.first = *before + 1;
      gap.last = message.first - 1;
      gap.found_at = message.first;
      if (trust_ == Trust::Trusted && book_at_ && *book_at_ + 1 >= message.first) {
        // A snapshot fetched after the loss already includes what was lost.
        gap.found_index = next_index_;
        gap.start_ms = gap.repaired_ms = last_snapshot_ms_;
        gap.repaired_index = last_snapshot_index_;
        report_.gaps.push_back(gap);
      } else {
        doubt(gap);
      }
    }
    last_seen_ = message.last;
  }

  if (fault) {
    doubt(*fault, message.first);
  } else if (message.snapshot) {
    repair(message);
    book_at_.reset();
  }

  const bool already_in_book = book_at_ && message.last <= *book_at_;
  if (trust_ == Trust::Trusted && !already_in_book) {
    undo_.clear();
    bool possible = true;
    for (const Change& change : message.changes)
      possible = possible && trusted_.apply(change, &undo_);
    trusted_.trim(message.depth, &undo_);
    const bool matches =
        !message.checksum ||
        trusted_.checksum(message.checksum->price_decimals, message.checksum->size_decimals) ==
            message.checksum->value;
    if (possible && matches) {
      book_at_ = message.last;
      if (doubted_) {
        const Damage found = damage(*doubted_, trusted_);
        for (auto gap = report_.gaps.rbegin(); gap != report_.gaps.rend(); ++gap) {
          if (gap->repaired_index != next_index_) break;
          gap->damage = found;
        }
      }
    } else {
      trusted_.roll_back(undo_);
      doubt(possible ? Cause::Checksum : Cause::Impossible, message.first);
    }
  }

  doubted_.reset();

  if (trust_ == Trust::Trusted) {
    report_.trusted_through = book_at_;
    last_trusted_ms_ = message.time_ms;
  } else {
    if (!(fault && message.snapshot)) {
      for (const Change& change : message.changes) assumed_.apply(change);
      assumed_.trim(message.depth);
    }
    if (!message.out_of_band) ++report_.in_doubt;
  }
  ++next_index_;
  return outcome();
}

}  // namespace s106
