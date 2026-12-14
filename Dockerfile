FROM node:26-alpine3.23

WORKDIR /home/code

# Install required system tools
RUN apk add --no-cache \
  git \
  bash \
  bash-completion \
  procps \
  curl

# Copy source code
COPY . .

# Expose the app port
EXPOSE 3000 9229
