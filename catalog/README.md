# Model catalog

`catalog/v1/models.json` is the list of models that AI Shell offers for the
providers that use an API key: Anthropic, Google, Z.AI, OpenAI and DeepSeek.

The file is used in two ways:

1. **Bundled.** It is compiled into the plugin, so a fresh install works
   offline.
2. **Served.** The plugin downloads the copy on the `main` branch at runtime,
   so a model change reaches users without a plugin or app release.

A change to this file on `main` therefore reaches every user within about an
hour and a half: up to 20 minutes for the endpoint to serve it, then the
plugin's next hourly check. Review it like a release.

## Changing the list

1. Edit `catalog/v1/models.json`. Within a provider, list the newest model
   first. The model picker keeps this order, and a new user starts on the
   first model that is enabled.
2. Set `updatedAt` to the current time (ISO 8601, UTC). The plugin uses the
   newer of the bundled and the downloaded catalog, so a change without a new
   `updatedAt` may never be picked up.
3. Run `pnpm test:run`. `tests/modelCatalog/schema.spec.ts` checks the file
   strictly: unknown fields, unknown providers, duplicate ids and invalid
   values all fail.

To take a change back, revert it and set a new `updatedAt`. The plugin follows
what the server has, even if it downloaded a newer catalog before.

## Format

```json
{
  "schemaVersion": 1,
  "updatedAt": "2026-12-22T18:00:00Z",
  "providers": {
    "anthropic": {
      "models": [
        {
          "id": "claude-opus-5",
          "displayName": "claude-opus-5",
          "contextWindow": 1000000,
          "temperature": 1,
          "thinking": "adaptive"
        }
      ]
    }
  }
}
```

The providers are `anthropic`, `google`, `zai`, `openai` and `deepseek`. A
catalog cannot add a provider, a URL, a header or an API key: those stay in
the plugin's code.

| Field              | Required | Meaning                                                                                                    |
| ------------------ | -------- | ---------------------------------------------------------------------------------------------------------- |
| `id`               | yes      | The model id sent to the provider's API.                                                                   |
| `displayName`      | no       | The name shown in the app. Defaults to `id`.                                                               |
| `contextWindow`    | no       | Input limit in tokens. Used for the context meter and auto-compact.                                        |
| `temperature`      | no       | The temperature to send. Defaults to 0.7.                                                                  |
| `thinking`         | no       | `"adaptive"` for Anthropic models that think by default. A thinking config is sent only for these.         |
| `status`           | no       | `"active"` (default) or `"deprecated"`. A deprecated model is off until the user turns it on.              |
| `minPluginVersion` | no       | The first plugin version that can use the model. Older plugins hide it.                                    |

Where to look up a provider's models:

- Anthropic: https://docs.anthropic.com/en/docs/about-claude/models/overview
- Google: https://ai.google.dev/gemini-api/docs/models
  (deprecations: https://ai.google.dev/gemini-api/docs/deprecations)
- Z.AI: https://docs.z.ai/devpack/overview
- OpenAI: https://platform.openai.com/docs/models
- DeepSeek: https://api-docs.deepseek.com/api/list-models

### Compatibility rules

Plugins that are already installed read every future version of this file, so:

- Adding a field is safe. A plugin ignores fields it does not know.
- A plugin drops an entry it cannot read and keeps the rest. Use
  `minPluginVersion` when a model needs behaviour that older plugins lack,
  instead of relying on that.
- Changing the meaning of a field, or the shape of the file, needs a new
  `catalog/v2/` served at a new URL. `v1` stays for the plugins that read it.

## How the plugin uses it

See `src/stores/modelCatalog.ts` and `src/modelCatalog/schema.ts`.

- At startup the plugin uses the newer of the bundled catalog and the one it
  downloaded last, then checks for a new one in the background. It asks the
  server at most once an hour, however many AI Shell tabs are open, and keeps
  checking while a tab stays open.
- A download that fails, or that does not validate, changes nothing. The worst
  case is the list that shipped with the plugin.
- Settings ▸ General ▸ "Update the model list automatically" turns the
  background check off. Settings ▸ Models ▸ "Check for new models" checks now.
- The request carries no cookies, no credentials and no data about the user.

## The endpoint

The plugin does not download from GitHub. It asks the Beekeeper Studio cloud,
which serves this repository's file from the app domain:

```
GET https://app.beekeeperstudio.io/api/plugins/bks-ai-shell/catalog/v1
```

What the endpoint must do:

- **Body.** Return the exact bytes of `catalog/v1/models.json` on the `main`
  branch of `beekeeper-studio/bks-ai-shell`. No wrapper object, no reformatting.
- **Status and type.** `200` with `Content-Type: application/json`.
- **Public.** No sign-in, no cookie, no API key. The plugin sends none.
- **CORS.** `Access-Control-Allow-Origin: *`. The plugin runs on the
  `plugin://` origin and sends a plain `GET` with only an `Accept` header, so
  there is no preflight request and `OPTIONS` does not need handling.
- **Revalidation.** Send an `ETag` that changes only when the file does, and
  answer `304 Not Modified` to a matching `If-None-Match`. The plugin fetches
  with `cache: "no-cache"`, so the browser asks again on every check, whatever
  `Cache-Control` says, and adds `If-None-Match` itself. An unchanged file is
  not sent again.
- **Caching.** The response may be cached for a few minutes. The cloud sends
  `Cache-Control: max-age=300, public`, like the plugin registry endpoints.
- **The copy on the server.** Do not call GitHub on each request. Keep a copy
  of the file and refresh it in the background. The cloud copies it every 10
  minutes, so with the caches a merged change is served within about 20
  minutes. If GitHub is unreachable or returns an error, keep serving the
  last good copy.
- **Errors.** If there is no copy to serve, answer with a `5xx`, with the
  CORS header. The plugin keeps the list it has and tries again later.
- **Size.** The plugin refuses a body larger than 512 KiB.

The URL is set in `src/stores/modelCatalog.ts`. For local work, override it
with `VITE_MODEL_CATALOG_URL`.
