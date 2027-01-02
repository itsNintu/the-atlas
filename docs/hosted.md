# Use Atlas in ChatGPT, Claude and Grok Bot

[Open Atlas](https://atlas.creator.gg/connect) · [Knowledge graph](https://atlas.creator.gg/brain) · [Machine clients](connectors.md)

Atlas keeps one hosted workspace. Connect a chat app to the HTTPS address below.
The app can ask for current, cited knowledge in the spaces you choose.

```text
https://atlas.creator.gg/mcp
```

## Give Atlas something to remember

1. Sign in to [Atlas](https://atlas.creator.gg/connect) with Creator Labs. An active Creator
   Platform membership with access to the selected workspace is required. The first visit
   can show an empty workspace. It will never connect someone else's memories by matching names.
2. Enable **Notebook**. **Notebook only** keeps your entries in the new notebook’s own
   space. If **Personal space** is available, choosing it makes the resulting memories
   readable by other agents with Personal access. This choice applies to the entire notebook.
3. Write a message in your own words. For example, in a fictional workspace you might
   record “The Lantern team moved its design review to Thursdays.” Save the message.
   Leave out passwords, logs, automated notices, copied transcripts and tool output.
4. Check the entry below the form. A saved message can still be waiting to be processed.
   Atlas can skip a message or find no supported facts. If processing failed, use
   **Retry processing**. The [graph](https://atlas.creator.gg/brain) shows what Atlas
   learned and which sources support it.

Existing users can choose an agent with readable memories during consent without creating
a notebook. The notebook works independently of any app connection.

## Add the connector

| App | Where to add Atlas |
| --- | --- |
| [ChatGPT](https://developers.openai.com/apps-sdk/deploy/connect-chatgpt/) | In the web app, open Settings → Apps → Advanced settings and enable developer mode. Return to Apps, choose Create app, name it Atlas, paste the URL above and choose OAuth. |
| [Claude](https://support.claude.com/en/articles/11175166) | On the web, open Settings → Connectors → Add custom connector. Name it Atlas, paste the URL above, add the connector and choose Connect. |
| [Grok Bot](https://docs.grok.com/grok-bot/mcp) | Add a custom remote MCP connector with the Atlas URL and OAuth. Choose one agent or notebook, check **Private space** and approve read access. |

Grok Bot can read only the selected private space. Personal and Business spaces
are shared and stay unavailable to Grok Bot. If an existing private space is
missing, check the Creator account and workspace before enabling a new notebook.
If this is your first visit and you want a new notebook, select **Private space**
and choose **Create private space**. This starts an empty notebook and prevents
linking this account to an older workspace. It gives Grok Bot no access.
Review the new space and select **Allow read access** separately.

These are **custom connections**. Availability depends on your plan, workspace settings and
administrator policy. No Atlas API key, local server or browser extension is required.
Use the URL exactly as shown. Signing in to Atlas and authorizing an app are separate steps.

1. Check the app and workspace on the Atlas approval page. Choose **My notebook**
   or one agent. Select only the spaces you want that app to read. For **Notebook
   only**, choose its private space. In ChatGPT or Claude, for a shared notebook, choose **Personal
   space**. This includes memories from other agents that share that space.
   Use the same notebook or shared space for those two apps to see the same evidence.
2. Choose **Allow read access** or **Deny access**. If there are no agents, use the
   notebook link in the approval page, then refresh the choices within ten minutes.
3. Enable Atlas for a conversation. Ask the app to look something up in Atlas and cite
   the source. For the fictional example, ask “Which day is the Lantern design review?”
   Open the citation in the browser and sign in to Atlas with access to that agent.
4. Repeat with the other app. The app can choose when to call a tool. If an answer lacks
   a source, ask for an explicit lookup.

## Control your data

- **Read access.** The connector offers `search`, `fetch` and `recall`. It returns current
  supported claims and protected links. It receives no permission to write, edit or
  erase messages. Installing a connector does not import a transcript or capture
  future chats. To save a new message, use the notebook or an independently
  [enrolled host](connectors.md).
- **Corrections.** Choose **Correct** on a notebook entry. Atlas removes its earlier
  contribution immediately and processes the replacement. Other sources can still
  support the same claim. **Withdraw** removes that entry’s support and erases the
  stored message text across revisions. Original text normally expires after 30 days, once processing is finished.
  Learned facts and evidence can last longer. You can replace or withdraw an expired entry.
- **Access.** [Connected apps](https://atlas.creator.gg/connect#apps-title) lists the
  selected spaces, last use and expiry. Disconnecting an app stops subsequent lookups
  and renewals. Signing out ends the connections approved in that session.
  Connect again to change spaces. Other sessions and machine clients have their own access.
- **Copies.** Revoking or withdrawing cannot recall a result already delivered to another
  service. Review chat retention and sharing in each app. Never share a workspace or
  connection with people who should not see its results.

## If a lookup comes back empty

Check processing status, agent and space selection, and whether the source still appears in
the graph. Search ranks words in supported memories. Try a specific name or phrase.
A conflict, correction, withdrawal or lost grant can remove a result. If Creator access
has expired, reconnect from the app. A temporary outage leaves the workspace protected.

For deployment and verification see [Cloudflare](cloudflare.md),
[the HTTP and consent contract](contract.md#hosted-connections) and
[the capability map](capabilities.md#hosted-connections).
