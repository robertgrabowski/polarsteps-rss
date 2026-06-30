# Polarsteps RSS Worker

A tiny Cloudflare Worker that turns a Polarsteps trip into an RSS 2.0 feed for use in feed readers, podcasts, or custom integrations.

## What it does

The worker:

- fetches trip data from the Polarsteps API
- builds an RSS feed from the trip’s steps
- includes step titles, links, publication dates, descriptions, and media enclosures
- supports public and private trips via the optional secret parameter

## Project structure

- src/index.js — worker entry point and RSS generation logic
- wrangler.toml — Cloudflare Wrangler configuration
- package.json — scripts and dependencies

## Requirements

- Node.js
- npm
- Cloudflare Wrangler

## Installation

```bash
npm install
```

## Local development

Start the worker locally:

```bash
npm run dev
```

By default, Wrangler serves the worker at:

```text
http://localhost:8787
```

## Usage

The worker accepts the trip ID in several ways:

- /trip/<tripid>?s=<secret>
- /trips/<tripid>?s=<secret>
- /<tripid>?s=<secret>
- ?tripid=<tripid>&s=<secret>

Examples:

```text
http://localhost:8787/trip/123456?s=your-secret
http://localhost:8787/123456
http://localhost:8787?tripid=123456
```

If the trip is private, provide the secret using the `s` query parameter.

## Response format

The worker returns:

- an RSS feed as XML when the trip is found
- a JSON error response for missing input, not found trips, or upstream errors

The generated RSS contains:

- channel metadata such as title, link, description, and language
- one `<item>` per step
- embedded images and video content in the item description
- enclosure metadata for the first media item of each step

## Deployment

Deploy the worker to Cloudflare:

```bash
npm run deploy
```

If this is your first deployment, you may need to authenticate Wrangler first:

```bash
npx wrangler login
```
