# InFloww integration preparation

The server-side module in `server/infloww.mjs` returns a disabled status by default. There is no scheduler, public integration route or configured provider endpoint. Workforce operations are independent of provider availability.

Once official documentation is available, implement an adapter with two functions. `page({stream,cursor,request})` retrieves one documented page and supplies items, a durable checkpoint and a completion flag. `normalize(stream,item)` validates the documented schema and returns only approved fields with a stable external ID. These are internal interfaces. A server-side credential supplier provides the exact headers required by the documented authentication scheme. Store credentials in Railway secrets. Extend the request helper if the documented authentication protocol needs refresh or another transport. Pin requests to the configured HTTPS origin and reject redirects.

Bounded runs validate pages and record size, retry transient read errors with backoff, respect short provider retry windows and stop on long retry windows. Resume after the provider permits another request. Each page commits normalized records and the checkpoint in one transaction. A competing synchronization that advanced the checkpoint causes the other writer to stop. Replays upsert by stream and external record ID. Logs contain counts only.

| Data | Destination and ownership |
|---|---|
| External employee identifier | Explicit mapping in `infloww_people` to a RAVELLE person ID. A human must resolve missing or ambiguous mappings. |
| Documented employee or workforce metrics | Source-specific records in `infloww_records` with external ID and synchronization time. Normalize units and reporting window only after the provider defines them. |
| Accounts, assigned roles, schedules, clock events, approved revenue | RAVELLE remains authoritative. The integration's storage routine only writes its source records and synchronization progress. |

Before connecting, obtain the official base URL and API version, authentication and token lifecycle, permitted scopes, endpoint definitions, stable IDs, metric units, timezone, pagination/change semantics, rate limits, retention requirements and sandbox access. Confirm availability and meaning of reply times and mass-message performance with InFloww. Then implement the adapter, define the reporting UI and scheduling cadence, and test against the authorized sandbox.
