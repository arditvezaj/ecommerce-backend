#!/bin/sh
# Runs before each cloud deploy: applies migrations, then creates whatever
# roles, settings and first administrator are missing. A failure stops the deploy.
set -e
node node_modules/prisma/build/index.js migrate deploy
node dist/scripts/bootstrap.js
