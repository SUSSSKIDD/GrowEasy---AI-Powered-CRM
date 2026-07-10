#!/usr/bin/env bash

set -eo pipefail

echo "========================================================="
echo "🚀 Starting GrowEasy AI CSV Importer Stack..."
echo "========================================================="

# Keep track of directory references
ROOT_DIR=$(pwd)

# 1. Start LocalStack Pro Docker container
echo "1. Booting LocalStack Pro Docker container..."
cd "${ROOT_DIR}/server"
docker-compose up -d

# 2. Wait for LocalStack to be ready
echo "2. Waiting for LocalStack endpoint (http://localhost:4566) to be healthy..."
until curl -s http://localhost:4566/_localstack/health > /dev/null; do
  echo -n "."
  sleep 2
done
echo ""
echo "✅ LocalStack is active and healthy!"

# 3. Provision AWS resources locally
echo "3. Provisioning S3, SQS, and DynamoDB resources..."
cd "${ROOT_DIR}/server"
./scripts/localstack-init.sh

# 4. Install dependencies and start the backend gateway in the background
echo "4. Installing server dependencies and launching server gateway..."
cd "${ROOT_DIR}/server"
npm install
npm run dev &
BACKEND_PID=$!

# 5. Install dependencies and start the client application
echo "5. Installing client dependencies and launching Next.js dashboard..."
cd "${ROOT_DIR}/client"
npm install
npm run dev

# Cleanup backend process when script is terminated
trap 'echo "Stopping backend server..."; kill $BACKEND_PID; exit' SIGINT SIGTERM EXIT
