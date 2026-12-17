#!/usr/bin/env bash
# One-time setup for a fresh Ubuntu 22.04/24.04 server (works on OCI Ampere A1 / ARM64).
# Run as the default user (ubuntu):  bash server-setup.sh
set -euo pipefail

echo "==> Installing rsync (used by the deploy workflow)"
sudo apt-get update -qq && sudo apt-get install -y -qq rsync >/dev/null

echo "==> Installing Docker"
if ! command -v docker >/dev/null; then
  curl -fsSL https://get.docker.com | sudo sh
  sudo usermod -aG docker "$USER"
fi

echo "==> Opening ports 80 and 443 in the host firewall"
# Oracle's Ubuntu images ship iptables rules that block everything except SSH.
if sudo iptables -L INPUT -n | grep -q "REJECT"; then
  for port in 80 443; do
    sudo iptables -C INPUT -p tcp --dport "$port" -j ACCEPT 2>/dev/null ||
      sudo iptables -I INPUT 5 -m state --state NEW -p tcp --dport "$port" -j ACCEPT
  done
  sudo apt-get install -y iptables-persistent >/dev/null
  sudo netfilter-persistent save
fi

echo "==> Adding 2 GB swap (helps the Next.js build on small machines)"
if [ ! -f /swapfile ]; then
  sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile
  sudo mkswap /swapfile && sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

sudo mkdir -p /opt/kvl && sudo chown "$USER" /opt/kvl
echo "==> Done. Log out and back in so the docker group applies."
