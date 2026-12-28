// Reads recordings of exchange feeds, line by line, and checks them.
#pragma once

#include "s106/book.hpp"

#include <memory>
#include <unordered_map>

struct yyjson_val;

namespace s106 {

enum class Format : std::uint8_t { Unknown, Coinbase, Binance, Kraken, Csv };

// One message of the chosen market, and the lines of the file it came from.
struct Entry {
  Message message;
  std::size_t offset = 0;
  std::size_t length = 0;
  // First earlier entry whose changes were folded into this snapshot. Equal to
  // the entry's own index when there are none.
  std::size_t folded_from = 0;
  Outcome outcome = Outcome::NoSnapshot;
};

class Capture {
 public:
  // With no market named, the first one in the file is checked.
  explicit Capture(std::string market = "") : market_(std::move(market)) {}

  // Accepts any slice of the file. A live recorder feeds one line at a time.
  void feed(std::string_view bytes);
  // Reads a last line that has no line ending.
  void finish();

  Format format() const { return format_; }
  const std::string& market() const { return market_; }
  const std::vector<std::string>& markets() const { return markets_; }
  const std::vector<Entry>& entries() const { return entries_; }
  Report report() const { return live_.report(); }
  Trust trust() const { return live_.trust(); }
  std::size_t unreadable() const { return unreadable_; }
  std::size_t first_unreadable_line() const { return first_unreadable_line_; }
  const std::string& first_problem() const { return first_problem_; }

  // The books as they stood just after one entry.
  const Replayer& at(std::size_t index);
  // The file without the lines that arrived while the book was in doubt.
  std::string sound() const;

 private:
  struct Columns {
    int seq = -1, time = -1, action = -1, side = -1, price = -1, size = -1;
  };

  void read_line(std::size_t offset, std::size_t length);
  void read_json(std::string_view line, std::size_t offset);
  void read_csv(std::string_view line, std::size_t offset);
  void flush_csv();
  void add(Message message, std::size_t offset, std::size_t length, std::size_t folded_from);
  void add(Message message, std::string_view line, std::size_t offset) {
    add(std::move(message), offset, line.size(), entries_.size());
  }
  void reject(const char* problem);
  void set_time(Message& message, std::optional<std::int64_t> time) const;
  // A line that may have changed the book but could not be read, where no number
  // would show that it is missing.
  void add_damaged(std::string_view line, std::size_t offset);
  bool chosen(std::string_view market);
  bool claim(Format format);
  std::int64_t now() const { return entries_.empty() ? 0 : entries_.back().message.time_ms; }

  void read_coinbase(yyjson_val* root, std::string_view line, std::size_t offset);
  const char* read_events(yyjson_val* root, Message& message);
  void read_binance(yyjson_val* root, std::string_view line, std::size_t offset);
  void read_kraken(yyjson_val* root, std::string_view line, std::size_t offset);

  std::string market_;
  std::vector<std::string> markets_;
  Format format_ = Format::Unknown;
  std::string text_;
  std::size_t line_start_ = 0;
  std::size_t line_number_ = 0;
  std::vector<Entry> entries_;
  Replayer live_;
  std::size_t unreadable_ = 0;
  std::size_t first_unreadable_line_ = 0;
  std::string first_problem_;

  Columns columns_;
  std::size_t header_length_ = 0;
  std::optional<Entry> pending_;     // CSV rows that share a number
  std::unordered_map<std::string, std::size_t> pending_rows_;  // and how often each came
  std::vector<Entry> repeats_;       // copies of the pending message, whole or in part
  bool next_damaged_ = false;        // a row without a number may belong to it

  // Binance updates, and how often each was put back on top of a snapshot. The limit
  // keeps the work in line with the size of the recording, whatever is in it.
  struct Update {
    std::size_t index = 0;
    int replays = 0;
  };
  static constexpr int kMaxReplays = 5;
  std::vector<Update> updates_;

  std::size_t kraken_depth_ = 0;
  int kraken_price_decimals_ = 0;
  int kraken_size_decimals_ = 0;

  std::unique_ptr<Replayer> cursor_;
  std::size_t cursor_next_ = 0;
};

// The engine's answers as JSON, shared by the website, the API and MCP.
std::string report_json(const Capture& capture);
std::string messages_json(const Capture& capture, std::size_t from, std::size_t count);
std::string book_json(Capture& capture, std::size_t index, std::size_t depth);
// The market over the whole recording, as a picture: `columns` moments, each with
// `rows` price bands and the size resting in them. `at` is the entry a column
// ends on. A cell is '.', a bid from '0' to '9' or an offer from 'a' to 'j'.
std::string history_json(const Capture& capture, std::size_t columns, std::size_t rows);
// Finds the entry that carried a number, or the gap that number fell into.
std::string find_json(const Capture& capture, std::uint64_t number);

}  // namespace s106
