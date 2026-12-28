# Architecture

One engine decides what can be trusted. The website, the API and the MCP server all ask it, so they cannot disagree. Everything else moves files to the engine, keeps them, or limits who may ask.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="map-dark.svg">
  <img src="map-light.svg" alt="A graph of the notes in this folder. The engine and the vault have the most links.">
</picture>

The map is drawn from the links between these notes, so it changes when they do. To explore it, open this folder as a vault in [Obsidian](https://obsidian.md) and turn on the graph view.

## The rules

- [Engine](engine.md): reads a recording and decides which books can be trusted

## In the browser

- [Website](website.md): checks, draws and replays recordings
- [Recorder](recorder.md): records a live market and repairs its own gaps

## On the server

- [API](api.md): the HTTP routes, and who may use them
- [MCP server](mcp-server.md): four read-only tools for an AI assistant
- [Vault](vault.md): keeps saved captures and runs the engine on them
- [Database](database.md): names, reports, keys and counts
- [Limits](limits.md): how much anyone may ask for
- [Deployment](deployment.md): how it runs on Cloudflare, and on Node

## Across the system

- [Flows](flows.md): the three requests that matter most, step by step
- [Security](security.md): what is trusted, and why a visitor cannot spend the owner's money

## Decisions

- [One engine everywhere](decisions/one-engine.md)
- [Doubt until a snapshot](decisions/doubt-until-snapshot.md)
- [Check in the browser first](decisions/browser-first.md)
- [Compute in a Durable Object](decisions/durable-object.md)
- [Count in the database](decisions/exact-counts.md)
