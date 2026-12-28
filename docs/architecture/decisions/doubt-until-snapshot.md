# Doubt until a snapshot

**Context.** After a lost message, some prices are wrong and most are not, and nothing in the feed says which.

**Choice.** From a gap until the next snapshot, the [engine](../engine.md) calls the whole book in doubt. When the snapshot arrives, it compares the two and reports how many of the ten best levels had been wrong.

**Turned down.**
- Trusting a level again once a later message sets it. That level is right, but the best price may still belong to an order that has gone.
- Guessing what was lost. A guess that looks like data is the problem this product is about.

**Cost.** It is cautious. In the measurements in the main README, a quarter of the books marked as in doubt had nothing wrong with them.
