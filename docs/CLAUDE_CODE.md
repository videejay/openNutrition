# Meal photos through Claude Code (your own Claude plan, no API key)

If you have a Claude plan (Pro or Max), your meal photos can be read by Claude Code, run by your
openNutrition server. Nothing extra to pay, no API key, and no second service to run.

**It is for your own photos only.** Anthropic's terms say each person uses their own credentials,
and one person's plan may not serve other people
([legal and compliance](https://code.claude.com/docs/en/legal-and-compliance)). So Claude Code is
used only for the account that switched it on, and for the other accounts on the server that this
admin ticks as their own. Everyone else keeps the server's normal provider (Ollama, or an API key).

## Set it up

In openNutrition, as the admin: **Settings, Photo analysis, Claude Code on this server**.

1. Switch on **Use my Claude plan for my photos**.
2. Choose how Claude Code signs in:
   - **The login on this server.** On the server, as the user that runs openNutrition, install
     Claude Code, run `claude` and sign in with `/login`. Nothing is stored in openNutrition.
     Works when the server runs without Docker, or when Claude Code is signed in inside the
     container.
   - **A setup token.** On a computer where Claude Code is signed in, run `claude setup-token`
     and paste the token it prints. This works with Docker too. The token is kept in the app's
     settings, and only the admin who saved it can use it.
3. **Save and test.** The page tells you whether Claude Code answered, or what is missing
   (not signed in, the plan's limit reached, Claude Code not installed).

From then on your photos go through Claude Code. The other settings on that page apply to
everyone else.

If there are more accounts on the server, the same section lists them under **My other
accounts on this server**. Switch on only the accounts that are yours.

## What happens to a photo

The photo and the question go to Claude Code as one message, in a fresh session that keeps
nothing. Claude Code has **no tools**: it cannot read files, run commands or reach the network. It
returns the answer in the app's format, and the app checks it like any other provider's answer.

Claude Code runs with a short list of environment variables (its path, its home folder for the
login, and the token if you use one). The database and the app's own secrets are not passed to it.

## When it does not work

- **Not signed in:** sign in on the server (`claude`, then `/login`), or paste a setup token.
- **The plan's limit is reached:** wait, or add the food by hand.
- **Claude Code not installed or cannot start:** nothing to install by hand. The Claude Agent SDK
  comes with its runtime, both in the container and with a plain `npm ci`.

## Notes

- A setup token is meant for Claude Code itself. Anthropic allows it only there, so using it in
  openNutrition is at your own risk, and it can get your Claude account limited. An API key from
  console.anthropic.com is the safe alternative (Settings, Photo analysis, Anthropic).
- Options: none. The model is the one Claude Code uses by default.
