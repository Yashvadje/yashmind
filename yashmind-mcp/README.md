# YashMind connector for Claude

Lets Claude draw on the YashMind board open on this computer: mind maps,
to-do boards and flowcharts.

1. `npm install` (once)
2. Add it to Claude: `claude mcp add --scope user yashmind -- node <this folder>/server.js`
3. In YashMind, open **Claude** in the right-hand tool bar and click
   **Link Claude on this computer**.

It listens only on this computer (127.0.0.1) and accepts only the YashMind
page. The drawing stays in your browser; what Claude reads with `get_board` is
sent to Claude as part of the conversation.
