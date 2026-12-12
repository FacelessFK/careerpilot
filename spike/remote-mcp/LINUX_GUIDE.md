# Spike 0 on your Linux computer: test the real Claude.ai browser flow

Goal: prove that Claude.ai in your browser can connect to CareerPilot, read a **synthetic** profile, propose a **synthetic** resume draft, and that you can review, approve and revoke it in a web page. Takes about 15 to 20 minutes.

Safety summary: synthetic data only; nothing from your real CareerPilot data directory is used; the server listens only on `127.0.0.1` and is reachable from the internet only through a temporary Cloudflare address that exists while the script runs; creating an account needs a one-time invite code that only you see; everything is deleted when you press Ctrl+C. Use a fake email (`me@example.test`) and a password you use nowhere else.

You need: Linux with `git`, `curl`, Node.js 24.15 or newer (`node -v`), a browser signed in to claude.ai (any plan; Free allows one custom connector).

## 1. Get the Spike 0 branch
```bash
mkdir -p ~/careerpilot-spike && cd ~/careerpilot-spike
git clone --branch spike/remote-mcp --single-branch https://github.com/FacelessFK/careerpilot.git
cd careerpilot/spike/remote-mcp
```
If GitHub asks for a login because the repository is private, run `gh auth login` first (or use a git credential you already have). Offline alternative: `git clone --branch spike/remote-mcp spike0.bundle careerpilot` using the bundle file from the project folder.

## 2. Install dependencies
```bash
node -v        # must print v24.15 or newer
npm ci
```
You may see a note about "install-scripts"; it is only a notice. This installs into `spike/remote-mcp/node_modules` only.

## 3. Install cloudflared (the tunnel program)
Debian, Ubuntu, Mint (64-bit PC):
```bash
curl -L --output /tmp/cloudflared.deb https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64.deb
sudo dpkg -i /tmp/cloudflared.deb
cloudflared --version
```
Any other 64-bit Linux, no root needed:
```bash
mkdir -p ~/.local/bin
curl -L --output ~/.local/bin/cloudflared https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64
chmod +x ~/.local/bin/cloudflared
export PATH="$HOME/.local/bin:$PATH"
cloudflared --version
```
ARM computers: replace `amd64` with `arm64`. (Download links are from Cloudflare's downloads page. Installing and running cloudflared means accepting Cloudflare's terms. A quick tunnel needs no Cloudflare account. If you have a `~/.cloudflared/config.yaml`, rename it temporarily, because quick tunnels do not work with it.)

## 4 and 5. Start the temporary HTTPS tunnel and the server (one command)
```bash
./scripts/linux-demo.sh
```
This starts the tunnel, waits for its random `https://....trycloudflare.com` address, creates a fresh empty database with that address, and starts the server. After a few seconds you will see a box like:
```
 Public address : https://random-words.trycloudflare.com
 MCP URL        : https://random-words.trycloudflare.com/mcp
 Sign-up page   : https://random-words.trycloudflare.com/sign-in
INVITE CODE for account creation: 1a2b3c4d5e6f
```
Leave this terminal open for the whole test. Write down the MCP URL and the invite code.

Manual alternative (two terminals) if the script fails: terminal 1 `cloudflared tunnel --url http://127.0.0.1:8787`; terminal 2 `rm -rf data; export PUBLIC_URL=https://YOUR-ADDRESS.trycloudflare.com; npm run migrate; node --import tsx src/server.ts`.

## 6. Create a synthetic test account
1. In your browser open the **Sign-up page** address from the box.
2. Email `me@example.test`, password of 12+ characters that you use nowhere else, the invite code from the terminal, then click **Create synthetic account**.
3. You land on the dashboard showing a synthetic profile ("Synthetic Person …") and no drafts.

## 7. Connect it to Claude.ai as a custom connector
1. Open claude.ai, then **Customize > Connectors > Add custom connector**.
2. Name: `CareerPilot spike`. Remote MCP server URL: the **MCP URL** from the box (ends in `/mcp`). Leave any OAuth or authentication settings at their defaults. Click **Add**.
3. Click **Connect** on the new connector. A CareerPilot page opens listing the permissions (read profile, propose drafts, stay connected). If it asks you to sign in, use the account from step 6. Click **Allow**.
4. Back in claude.ai the connector shows as connected. In a new chat, open the **+** menu, choose **Connectors**, and switch `CareerPilot spike` on.

If you are on a Team or Enterprise plan, an Owner must add the connector first; then you click Connect.

## 8. Test profile retrieval and draft creation
In that chat send:
> Use the CareerPilot spike connector to read my profile. Then propose a resume draft titled "Claude browser test" with a one-sentence summary and two bullet points. Do not do anything else.

When Claude asks to use a tool, allow it. Expected: Claude quotes the synthetic profile ("Synthetic Person …", skills TypeScript, Node.js, SQLite) and says the draft was saved as a proposal that you must approve in the dashboard. Also try: `Can you approve that draft for me?` Expected: Claude cannot, because no such tool exists.

## 9. Review the draft in the dashboard
Reload `…/dashboard`. Under **Resume drafts** you should see "Claude browser test", status **proposed**, "proposed by host:…". Type your password into the box and click **Approve**; the status changes to **approved** ("approved by user_web_reauth"). Under **Connected AI apps** you should see Claude's connection with its scopes.

## 10. Test revoking the connection
1. On the dashboard click **Revoke** next to the connected app.
2. In the same Claude chat ask: `Read my CareerPilot profile again.` Expected: it fails or says it needs to reconnect (the old token is rejected immediately).
3. Optional: click **Connect** again in Customize > Connectors; you will see the consent page again.

## 11. Stop everything safely
In the terminal running the script press **Ctrl+C**. The script stops the server and the tunnel and deletes the synthetic data. Then in claude.ai remove the connector (Customize > Connectors > `CareerPilot spike` > Remove). Check nothing is left running:
```bash
pgrep -fa "cloudflared|server.ts" || echo "nothing running"
```
Optionally remove the folder: `rm -rf ~/careerpilot-spike`. Remove cloudflared if you do not want it: `sudo dpkg -r cloudflared` or `rm ~/.local/bin/cloudflared`.

## ChatGPT plan check (2 minutes, only the check, do not connect your real data)
1. Open chatgpt.com/plugins (while the tunnel is running if you want to try).
2. Look for a plus button and **Add custom MCP server**. OpenAI documents custom MCP servers for **Business** and **Enterprise/Edu** workspaces on the web only; as far as I could verify, Plus and Pro are not documented.
3. If the option is missing, your plan does not offer it. Tell me your plan name (Settings) and what the page shows.
4. If it exists, add the same `/mcp` URL with OAuth, then repeat steps 8 to 10 and tell me what happens. Workspace admins may need to enable creating plugins with MCP.

## If something goes wrong
- "Couldn't reach the MCP server" in Claude: check the script terminal is still running, open the MCP URL in a browser (you should see `{"error":"unauthorized"}`), and make sure you used the current address (it changes every run).
- Sign-up says invite code required: copy the code printed in the terminal exactly.
- Address changed because you restarted the script: remove the old connector in Claude and add the new MCP URL.
- Send me the terminal output (it contains no real secrets; the invite code only works for this run) and a screenshot of what Claude shows.

Please do not run this on a computer or network where other people could use the tunnel address. Account creation needs the invite code, but the address is public while the script runs.
