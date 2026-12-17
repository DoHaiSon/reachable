#!/usr/bin/env bash
# Prepare (up) or undo (down) the local lab network. Needs root.
# up: lab names in /etc/hosts, lab CA trusted, packet drops, DNS stub, optional delay.
# NO_NSS=1 skips the user NSS store (do it as the browser user). DELAY_MS=25 adds that one-way delay on loopback when netem is available.
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
names="lab.test ok.test slow.test cdn.test mixed.test wrong.test"
if [ "${1:-up}" = down ]; then
  sed -i '/# reachable-lab$/d' /etc/hosts
  iptables -D INPUT -i lo -p tcp --dport 9100 -j DROP 2>/dev/null
  iptables -D INPUT -i lo -d 127.0.0.3 -j DROP 2>/dev/null
  [ -e /etc/resolv.conf.lab-bak ] && mv -f /etc/resolv.conf.lab-bak /etc/resolv.conf
  tc qdisc del dev lo root 2>/dev/null
  echo "lab network down"; exit 0
fi
echo "127.0.0.1 $names # reachable-lab" >> /etc/hosts
cp "$here/certs/ca.crt" /usr/local/share/ca-certificates/reachable-lab.crt && update-ca-certificates >/dev/null
if [ -z "${NO_NSS:-}" ] && command -v certutil >/dev/null; then
  mkdir -p "$HOME/.pki/nssdb"
  [ -e "$HOME/.pki/nssdb/cert9.db" ] || certutil -N -d "sql:$HOME/.pki/nssdb" --empty-password
  certutil -A -d "sql:$HOME/.pki/nssdb" -n reachable-lab -t "C,," -i "$here/certs/ca.crt"
fi
iptables -A INPUT -i lo -p tcp --dport 9100 -j DROP
iptables -A INPUT -i lo -d 127.0.0.3 -j DROP
mv -f /etc/resolv.conf /etc/resolv.conf.lab-bak
echo "nameserver 127.0.0.1" > /etc/resolv.conf
if [ "${DELAY_MS:-0}" -gt 0 ]; then
  if tc qdisc add dev lo root netem delay "${DELAY_MS}ms" 2>/dev/null; then echo "netem ${DELAY_MS}ms on lo"
  else echo "netem not available, no added delay"; fi
fi
echo "lab network up"
