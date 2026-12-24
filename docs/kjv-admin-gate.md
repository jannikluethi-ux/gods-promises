# King James access controls

This page describes how the gate works and how an administrator changes it. It is not a legal determination. Changing a setting does not grant rights in the Authorized Version.

## What is in force

**No configuration is required.** The gate ships with built-in defaults in code (`api/_lib/kjv-access.js`), so a plain deploy serves King James text with zero environment variables set:

- The gate is **on by default**.
- The **default allowlist** is: `CA, CH, DE, AT, US, AU, NZ, ZA, IE, NL, FR`.
- `GB`, `GG`, `JE`, and `IM` are **always blocked** — they are not in the default list, and listing them anywhere (defaults or environment) does not unblock them. They stay blocked unless `KJV_ENABLE_RESTRICTED` is exactly `true` after written Cambridge permission (see below).

Environment variables are now **optional overrides**. When a variable is set, it wins over the built-in default; when it is unset or empty, the default applies. A public request cannot set any of them.

| Variable | Accepted values | Effect |
| --- | --- | --- |
| `KJV_GLOBAL_ENABLED` | Unset or empty uses the built-in default: **on**. Exactly `true` is on. Exactly `false` is off. Any other value, including `TRUE`, ` true `, `1`, or `yes`, is a broken setting and the gate stays off | To disable KJV entirely, set this to exactly `false` and redeploy |
| `KJV_ALLOWED_COUNTRIES` | Unset or empty uses the built-in default list (`CA,CH,DE,AT,US,AU,NZ,ZA,IE,NL,FR`). Otherwise a comma-separated list of ISO 3166-1 alpha-2 codes that **replaces** the default list entirely. Spaces around commas are allowed. Letters may be upper or lower case and are read as upper case. `UK`, `ENG`, `SCT`, `WLS`, and `NIR` are read as `GB`. A token that is not two letters rejects the whole list | To change which countries are served, set this to the full list you want — it does not add to the defaults. A country that is not on the effective list is denied. A broken list denies everyone |
| `KJV_RESTRICTED_COUNTRIES` | Same list format. Unset or empty adds nothing. `GB`, `GG`, `JE`, and `IM` are always restricted even if this variable omits them | Extra codes can be added. A broken list denies everyone |
| `KJV_ENABLE_RESTRICTED` | Same exact `true` / `false` / unset rule (no built-in default change: unset means off) | After written Cambridge permission, exactly `true` lets a restricted code through only when the gate is enabled and that code is also on the effective allowlist |

A broken value is not shown to visitors. The server logs `KJV config invalid:` and the variable name only, and the decision reason is `config_invalid`. The public body stays “KJV is not available in your region.”

`UK`, `ENG`, `SCT`, `WLS`, and `NIR` are read as `GB`. Vercel reports England, Wales, Scotland, and Northern Ireland as `GB`.

A missing, unknown, or malformed visitor country is always denied, with or without overrides. Responses stay `Cache-Control: private, no-store`, and a denial never contains verse text.

There is no admin screen in the app and no request that returns this configuration. Team members change the variables in the Vercel project settings for the environment they mean to change. Preview and production are separate. Because the defaults live in code, changing the defaults themselves means editing `DEFAULT_ALLOWED_COUNTRIES` (or the default-on behaviour) in `api/_lib/kjv-access.js` and redeploying.

Vercel records who changed an environment variable, the time, and the project. This app does not copy that log. A change made outside Vercel would not appear there.

## Future table

An earlier draft of this work designed an audited config table in Supabase
(`hpd_admin.kjv_access_config` / `kjv_access_audit`). That migration was
never applied and was **not** carried into this codebase: the built-in code
defaults plus the optional environment overrides above are the only live
gate. If an audited, database-backed
config is ever wanted, it has to be designed and reviewed again from
scratch. Do not treat this note as a migration that is waiting to run.
