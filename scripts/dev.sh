#!/bin/bash
# Development server starter with proper .env.local loading
# This ensures .env.local takes precedence over system environment variables

# Load .env.local and export all VITE_ variables
if [ -f .env.local ]; then
  echo "Loading environment variables from .env.local..."
  export $(grep -v '^#' .env.local | grep 'VITE_' | xargs)
fi

# Then .env.development.local, which wins. It exists for one reason: .env.local
# holds the LIVE Clerk publishable key, and Clerk serves that key to
# reckley.co.uk alone, so with it the app cannot start on localhost at all.
# .env.development.local carries the development instance's publishable key
# (the one Vercel previews are built with) for `npm run dev` only. Exported
# here because a variable already in the environment beats Vite's own reading
# of the file. It is ignored by git, and a build never reads it.
if [ -f .env.development.local ]; then
  echo "Loading development overrides from .env.development.local..."
  export $(grep -v '^#' .env.development.local | grep 'VITE_' | xargs)
fi

# Start Vite dev server directly (not via npm to avoid loop)
npx vite
