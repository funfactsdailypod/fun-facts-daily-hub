#!/bin/zsh
cd "$(dirname "$0")"
open "http://localhost:8095" &
/usr/bin/ruby server.rb
