#!/bin/sh

set -e

echo "remove old files"
sudo rm -rf node_modules yarn.lock package-lock.json postgres_data dist

# Build the Docker image
echo "Building Docker image..."
docker build -t node26 -f Dockerfile . --no-cache

# Use docker-compose run to create a temporary container to install dependencies
echo "Installing dependencies inside the container..."
docker compose -f docker-compose.yml run --rm report_and_analysis npm install

echo "All steps completed successfully"