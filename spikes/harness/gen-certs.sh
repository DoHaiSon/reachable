#!/usr/bin/env bash
# Make a throwaway CA and two server certificates for the local lab.
# lab.crt covers the lab names, other.crt covers other.test only.
set -euo pipefail
dir="$(cd "$(dirname "$0")" && pwd)/certs"
mkdir -p "$dir" && cd "$dir"
openssl req -x509 -newkey rsa:2048 -nodes -days 30 -subj "/CN=Reachable lab CA" \
  -keyout ca.key -out ca.crt 2>/dev/null
make_cert() {
  openssl req -newkey rsa:2048 -nodes -subj "/CN=$1" -keyout "$1.key" -out "$1.csr" 2>/dev/null
  printf 'subjectAltName=%s\nbasicConstraints=CA:FALSE\nextendedKeyUsage=serverAuth\n' "$2" > "$1.ext"
  openssl x509 -req -in "$1.csr" -CA ca.crt -CAkey ca.key -CAcreateserial -days 30 \
    -extfile "$1.ext" -out "$1.crt" 2>/dev/null
}
make_cert lab "DNS:lab.test,DNS:ok.test,DNS:slow.test,DNS:cdn.test,DNS:mixed.test"
make_cert other "DNS:other.test"
echo "certs in $dir"
