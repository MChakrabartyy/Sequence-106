# Flows

## Checking a file on the website

Nothing leaves the browser. See [website](website.md) and [engine](engine.md).

```mermaid
sequenceDiagram
    actor Visitor
    participant Page as Website
    participant Engine as Engine in the tab
    participant Store as IndexedDB
    Visitor->>Page: Choose a file
    Page->>Engine: Feed it in slices
    Engine-->>Page: Report
    Page->>Store: Keep the report and the file
    Visitor->>Page: Pick a moment on the map
    Page->>Engine: Book at that message
    Engine-->>Page: The book, and the last one that can be trusted
```

## Repairing a live recording

See [recorder](recorder.md).

```mermaid
sequenceDiagram
    participant Exchange
    participant Recorder
    participant Engine as Engine in the tab
    Exchange->>Recorder: Message 105
    Recorder->>Engine: Feed
    Exchange--xRecorder: Message 106 is lost
    Exchange->>Recorder: Message 107
    Recorder->>Engine: Feed
    Engine-->>Recorder: In doubt since 105
    Recorder->>Exchange: Ask for a new snapshot
    Exchange->>Recorder: Snapshot
    Recorder->>Engine: Feed
    Engine-->>Recorder: Trusted, and how wrong the old book was
```

## Saving through the API

The order matters: the cheapest refusals come first. See [API](api.md), [limits](limits.md), [vault](vault.md) and [database](database.md).

```mermaid
sequenceDiagram
    actor Caller
    participant API
    participant DB as Database
    participant Vault
    Caller->>API: POST /v1/recordings
    API->>DB: Count this minute and this day
    API->>DB: Whose key is this?
    API->>DB: Count this save
    API->>API: Read the body, up to 1.5 MB
    API->>Vault: Check it
    Vault-->>API: Report
    API->>DB: Insert the row, if there is room
    API->>Vault: Keep the capture
    API-->>Caller: 201 with the report
```
