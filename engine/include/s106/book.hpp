// Sequence 106: the order book and the rules for trusting it.
#pragma once

#include <cstddef>
#include <cstdint>
#include <functional>
#include <map>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

namespace s106 {

// Prices and sizes are whole numbers of the smallest unit, 1e-8. Floating point
// would leave dust at a level that should have reached zero.
constexpr int kScaleDigits = 8;

enum class Side : std::uint8_t { Bid, Offer };

// Parses "100.03" exactly. Returns nothing for malformed text, more than eight
// significant decimals, or a value that does not fit.
std::optional<std::int64_t> parse_decimal(std::string_view text);
std::string format_decimal(std::int64_t value);

struct Change {
  Side side;
  bool absolute;  // true: the level is now `size`. false: add `size` to it.
  std::int64_t price;
  std::int64_t size;
};

// Kraken numbers nothing. It sends a CRC32 of the ten best levels instead, over
// digits printed at the market's own precision.
struct Checksum {
  std::uint32_t value;
  int price_decimals;
  int size_decimals;
};

struct Message {
  std::uint64_t first = 0;  // Binance sends ranges; elsewhere first == last.
  std::uint64_t last = 0;
  std::int64_t time_ms = 0;
  bool timed = true;  // false when the message had no time, and time_ms is a stand-in
  bool snapshot = false;
  // The snapshot was fetched beside the stream (Binance), so its number says
  // where the book stands and nothing about which messages arrived.
  bool out_of_band = false;
  // The feed began again on a new connection. Whatever was sent in between is
  // lost, and nothing says how much that was.
  bool restart = false;
  // Part of it could not be read, so what it did to the book is not known.
  bool damaged = false;
  std::vector<Change> changes;
  std::optional<Checksum> checksum;
  std::size_t depth = 0;  // keep only this many levels a side; 0 keeps all
};

using Bids = std::map<std::int64_t, std::int64_t, std::greater<>>;
using Offers = std::map<std::int64_t, std::int64_t>;

// What a level held before it was changed, so a bad message can be undone.
struct Before {
  Side side;
  std::int64_t price;
  std::int64_t size;
};

class Book {
 public:
  // Returns false, leaving the level alone, if it would go below zero.
  bool apply(const Change& change, std::vector<Before>* undo = nullptr);
  void trim(std::size_t depth, std::vector<Before>* undo = nullptr);
  void roll_back(const std::vector<Before>& undo);
  void clear();
  std::uint32_t checksum(int price_decimals, int size_decimals) const;
  const Bids& bids() const { return bids_; }
  const Offers& offers() const { return offers_; }
  std::optional<std::int64_t> spread() const;

 private:
  Bids bids_;
  Offers offers_;
};

enum class Trust : std::uint8_t { NoSnapshot, Trusted, InDoubt };

enum class Cause : std::uint8_t {
  Missing,     // message numbers were skipped
  Restart,     // the feed reconnected
  Checksum,    // the exchange's checksum disagreed with the book
  Impossible,  // a level would have gone below zero
  NoSnapshot,  // the recording began without a starting book
  Unreadable,  // part of a message could not be read
};

// How far a book built without the lost messages had drifted from the real one,
// over the ten best levels of each side, when a snapshot showed the truth.
struct Damage {
  std::size_t compared = 0;  // levels in either book, down to the real tenth
  std::size_t wrong = 0;     // of those, the ones missing, extra or of another size
  std::int64_t price = 0;    // the larger error in the best bid or the best offer
};
Damage damage(const Book& assumed, const Book& real);

struct Gap {
  Cause cause = Cause::Missing;
  std::uint64_t first = 0;     // first missing number; Missing only
  std::uint64_t last = 0;      // last missing number; Missing only
  std::uint64_t found_at = 0;  // number of the message that revealed it
  std::size_t found_index = 0;
  std::int64_t start_ms = 0;  // time of the last trusted message
  std::optional<std::size_t> repaired_index;
  std::int64_t repaired_ms = 0;
  std::optional<Damage> damage;
};

struct Report {
  std::uint64_t received = 0;
  std::uint64_t missing = 0;
  std::uint64_t ignored = 0;   // repeated or older numbers
  std::uint64_t in_doubt = 0;  // messages received while the book was in doubt
  std::int64_t doubt_ms = 0;
  std::int64_t longest_doubt_ms = 0;
  std::optional<std::uint64_t> trusted_through;
  std::vector<Gap> gaps;
};

// What became of one message.
enum class Outcome : std::uint8_t { Trusted, InDoubt, NoSnapshot, Ignored };

// Applies messages in order, and stops trusting the book at a gap. The trusted
// book freezes there; `assumed` carries on regardless, which is what a reader
// that ignores the gap would be showing.
class Replayer {
 public:
  Outcome push(const Message& message);

  Trust trust() const { return trust_; }
  const Book& trusted() const { return trusted_; }
  const Book& assumed() const { return trust_ == Trust::Trusted ? trusted_ : assumed_; }
  // Counts a doubt that is still open up to the last message.
  Report report() const;

 private:
  void doubt(Gap gap);
  void doubt(Cause cause, std::uint64_t found_at);
  static void add_doubt(Report& report, std::int64_t lasted);
  void repair(const Message& message);
  Outcome outcome() const;

  Trust trust_ = Trust::NoSnapshot;
  Book trusted_;
  Book assumed_;  // in use only while the book is not trusted
  std::optional<Book> doubted_;  // what a snapshot has just replaced
  Report report_;
  std::vector<Before> undo_;
  std::optional<std::uint64_t> last_seen_;  // last number on the stream
  std::optional<std::uint64_t> book_at_;    // number the book stands at
  std::size_t next_index_ = 0;
  bool clock_started_ = false;
  std::int64_t last_trusted_ms_ = 0;
  std::int64_t now_ms_ = 0;
  std::int64_t doubt_since_ms_ = 0;
  std::size_t last_snapshot_index_ = 0;
  std::int64_t last_snapshot_ms_ = 0;
};

}  // namespace s106
