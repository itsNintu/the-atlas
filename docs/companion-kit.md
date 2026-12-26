# Atlas companion host kit

Use this kit to connect a trusted server-side agent to an existing Atlas
service. It contains the TypeScript and Python clients, example message
loops, a read-only MCP subprocess and optional offline draft checks. The
archive leaves out the database, server, credentials, provider settings
and automatic Connect adapters.

## Start offline

Compare `sha256sum host.tar.gz` with the digest from a trusted source.
Extract into a new private directory on Linux. From `atlas-companion-v1`
you can check the clients without signing in, installing dependencies or
contacting a service. Use the check for your host.

```sh
# Bun 1.4.4
test "$(bun --version)" = "$(cat .bun-version)"
bun --no-env-file --no-install -e 'import {openMessageLoop} from "./plugins/atlas-companion/message-loop.ts"; console.log(typeof openMessageLoop)'
bun run --silent cli help

# Python 3.10 or later
python3 -I -S -B -c 'import sys; sys.path.insert(0, "plugins/atlas-companion"); from message_loop import MessageLoop; print(MessageLoop.__name__)'
```

Expect `function`, the `companion-stdio` usage line and `MessageLoop`.
Keep files from one revision together. `REVISION` records the Git commit.

## Connect one host

Give your host a dedicated, bound agent credential from a compatible
service. Keep it private and separate from the kit. The host controls who
is present, the thread ID and permission to record. The message loops
default to an unverified speaker, shared audience and no recording.

- Follow the [TypeScript example](../plugins/atlas-companion/README.md)
  or [Python example](../plugins/atlas-companion/python.md) to integrate
  a message loop. Use a single capture path.
- For an MCP host, follow the [stdio instructions](../plugins/atlas-companion/stdio.md).
  The kit supports `bun run --silent cli companion-stdio` with the same
  options as the checkout. It verifies the binding against the server and
  writes a new private file. Keep the extracted directory in place while
  using that launcher.
- Optional [draft checks](../scripts/companion-draft-model/README.md#use-from-a-host)
  run in the host without contacting Atlas.

The [companion guide](../docs/companion.md) and [host contract](../docs/contract.md#companion-hosts)
are included for reference. Provisioning, `companion-check`, server setup,
trials, training and links to server source and tests require the full
repository.

For a Linux server using OAuth, verify the process there with
`companion-check --expect-subscription-worker` and the agent credential
as shown in the [connection check](companion.md#check-the-connection).
The sign-in directory and JEV file stay on the service machine. Do not
package them with the clients.

## Build and verify in the full repository

Use a reviewed checkout with Bun 1.4.4 and Git supporting
`archive --add-virtual-file`. The packer exports an explicit list from
`HEAD`, ignores uncommitted edits and refuses to overwrite a file.
The trial runs both clients on Linux. Put a trusted Python 3.10 or later
with standard-library SSL support on `PATH` as `python3`. Install the
server dependencies in the checkout. The exported clients need no packages.

```sh
umask 077
bun install --frozen-lockfile
dir=$(mktemp -d)
bun run --silent pack:companion "$dir/host.tar.gz"
tar -xzf "$dir/host.tar.gz" -C "$dir"
kit="$dir/atlas-companion-v1"
test "$(cat "$kit/REVISION")" = "$(git rev-parse HEAD)" &&
  bun run test:companion-cloud --client-root "$kit"
```

The packer prints the revision and SHA-256 of `$dir/host.tar.gz`. Keep
that digest for the receiving host. Look for `"ok":true` from the trial.
Running `bun run test:companion-cloud` without `--client-root` checks the
clients and full CLI in the checkout. Linux CI runs that command and
also tests an extracted kit built from a separate test commit.

Only point the trial at trusted code. It runs the extracted clients against
a disposable local service with synthetic messages and no providers.
Expect 56 checks. One explicit private assertion tests owner recall,
both message loops, guest and shared-audience isolation and deletion.
A second conversation checks both clients against an authored support
request, a one-turn override, a speaker change, a pending and completed
review and a withdrawal with no new claim. Each client makes 59 support
and review reads. These include 43 direct checks and eight pairs of
turns in the host loop. The trial verifies that only the ordinary
exchange in each pair reaches the queue. It also edits a scripted
request and withdrawal after their prompts have been deleted. Three more
conversations cover an incident and an earlier assistant view, each speaker's
reason for a proposal and the person the owner phoned after an event.
These add nine, twelve and twelve reads respectively. Both clients must
agree on what the host sees during edits and after deleting each source.
The separate pending messages stay unprocessed until edited or removed.
If `stage` is `python_runtime`, check the selected interpreter with
`python3 -I -S -B -c 'import ssl, sys; print(sys.version)'`. A
production-only install (`bun install --frozen-lockfile --production`)
also suffices for this trial in a fresh checkout.
