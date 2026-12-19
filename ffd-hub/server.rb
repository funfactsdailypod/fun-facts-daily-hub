#!/usr/bin/env ruby
# frozen_string_literal: true

require 'webrick'
require 'json'
require 'socket'
require 'net/http'
require 'uri'
require 'fileutils'

PORT = (ENV['PORT'] || 8095).to_i
PUBLIC_DIR = File.expand_path('public', __dir__)
DATA_DIR = File.expand_path('data', __dir__)
LIKES_FILE = File.join(DATA_DIR, 'likes.json')
RSS_URL = 'https://feeds.megaphone.fm/ARML3789803370'

FileUtils.mkdir_p(DATA_DIR)

ROOMS = {}
ROOMS_MUTEX = Mutex.new
LIKES_MUTEX = Mutex.new
RSS_MUTEX = Mutex.new

@rss_cache = { fetched_at: 0, data: nil }

def load_likes
  return {} unless File.exist?(LIKES_FILE)

  JSON.parse(File.read(LIKES_FILE))
rescue StandardError
  {}
end

def save_likes(data)
  File.write(LIKES_FILE, JSON.pretty_generate(data))
end

def clean_desc(raw)
  (raw || '')
    .gsub(/<[^>]+>/, ' ')
    .gsub(/&nbsp;/, ' ')
    .gsub(/&amp;/, '&')
    .gsub(/&#39;|&rsquo;/, "'")
    .gsub(/&ldquo;|&rdquo;|&quot;/, '"')
    .gsub(/\s+/, ' ')
    .sub(/\s*Listen Ad-Free on Patreon[\s\S]*$/i, '')
    .sub(/\s*More to explore:[\s\S]*$/i, '')
    .sub(/\s*Fun Facts Daily is an Airwave Media Podcast[\s\S]*$/i, '')
    .strip
    .slice(0, 320)
end

def fetch_latest_rss_metadata
  now = Time.now.to_i
  RSS_MUTEX.synchronize do
    return @rss_cache[:data] if @rss_cache[:data] && (now - @rss_cache[:fetched_at] < 600)
  end

  uri = URI.parse(RSS_URL)
  xml = nil
  Net::HTTP.start(uri.hostname, uri.port, use_ssl: (uri.scheme == 'https'), open_timeout: 6, read_timeout: 12) do |http|
    req = Net::HTTP::Get.new(uri)
    req['User-Agent'] = 'FunFactsDailyHub/2.0'
    res = http.request(req)
    xml = res.body.to_s.force_encoding('UTF-8') if res.is_a?(Net::HTTPSuccess)
  end
  return nil unless xml

  items = xml.scan(/<item>[\s\S]*?<\/item>/)
  latest = nil
  items.each do |item|
    title = item[/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i, 1].to_s.strip
    ep_type = item[/<itunes:episodeType>([\s\S]*?)<\/itunes:episodeType>/i, 1].to_s.strip.downcase
    next if ep_type == 'trailer' || ep_type == 'bonus' || title =~ /^(You Might Also Like|Introducing|Preview|Trailer)/i

    guid = item[/<guid[^>]*>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/guid>/i, 1].to_s.strip
    pub_date = item[/<pubDate>([\s\S]*?)<\/pubDate>/i, 1].to_s.strip
    duration_sec = (item[/<itunes:duration>([\s\S]*?)<\/itunes:duration>/i, 1] || 840).to_i
    raw_img = item[/<itunes:image[^>]*href="([^"]+)"/i, 1].to_s.gsub('&amp;', '&')
    art_url = raw_img.sub('max-w=3000&max-h=3000', 'max-w=600&max-h=600')
    audio_url = item[/<enclosure[^>]*url="([^"]+)"/i, 1]
    raw_desc = item[/<content:encoded>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/content:encoded>/i, 1] ||
               item[/<description>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/description>/i, 1]

    latest = {
      guid: guid,
      title: title,
      pubDate: pub_date,
      durationSec: duration_sec,
      artworkUrl: art_url,
      audioUrl: audio_url,
      description: clean_desc(raw_desc)
    }
    break
  end

  if latest
    RSS_MUTEX.synchronize do
      @rss_cache = { fetched_at: now, data: latest }
    end
  end
  latest
rescue StandardError
  nil
end

def detect_lan_ip
  addr = Socket.ip_address_list.find { |a| a.ipv4_private? && !a.ipv4_loopback? }
  addr ? addr.ip_address : 'localhost'
rescue StandardError
  'localhost'
end

def now_ms
  (Time.now.to_f * 1000).to_i
end

def merge_room(existing, incoming)
  return incoming unless existing.is_a?(Hash) && incoming.is_a?(Hash)

  merged = incoming['_lastUpdateRole'] == 'player' ? existing.dup : existing.merge(incoming)
  old_p = existing['players'] || {}
  new_p = incoming['players'] || {}
  players = {}
  (old_p.keys | new_p.keys).each do |pid|
    if old_p[pid] && new_p[pid]
      answers = (old_p[pid]['answers'] || {}).merge(new_p[pid]['answers'] || {})
      players[pid] = old_p[pid].merge(new_p[pid]).merge('answers' => answers)
    else
      players[pid] = (new_p[pid] || old_p[pid]).dup
    end
  end
  merged['players'] = players
  merged['updatedAt'] = now_ms
  merged
end

LAN_IP = detect_lan_ip
LAN_URL = "http://#{LAN_IP}:#{PORT}"

mime_types = WEBrick::HTTPUtils::DefaultMimeTypes.dup
mime_types['js'] = 'application/javascript; charset=utf-8'
mime_types['mjs'] = 'application/javascript; charset=utf-8'
mime_types['json'] = 'application/json; charset=utf-8'
mime_types['css'] = 'text/css; charset=utf-8'
mime_types['html'] = 'text/html; charset=utf-8'
mime_types['svg'] = 'image/svg+xml'
mime_types['png'] = 'image/png'
mime_types['webmanifest'] = 'application/manifest+json; charset=utf-8'

server = WEBrick::HTTPServer.new(
  Port: PORT,
  BindAddress: '0.0.0.0',
  DocumentRoot: PUBLIC_DIR,
  MimeTypes: mime_types,
  Logger: WEBrick::Log.new($stderr, WEBrick::Log::WARN),
  AccessLog: []
)

server.mount_proc '/api/network-info' do |_req, res|
  res.status = 200
  res['Content-Type'] = 'application/json; charset=utf-8'
  res.body = JSON.generate({ lanIp: LAN_IP, port: PORT, lanUrl: LAN_URL })
end

server.mount_proc '/api/latest-rss' do |_req, res|
  res['Content-Type'] = 'application/json; charset=utf-8'
  res['Cache-Control'] = 'public, max-age=300'
  latest = fetch_latest_rss_metadata
  if latest
    res.status = 200
    res.body = JSON.generate(latest)
  else
    res.status = 503
    res.body = JSON.generate({ error: 'RSS feed temporarily unreachable' })
  end
end

server.mount_proc '/api/likes' do |req, res|
  res['Content-Type'] = 'application/json; charset=utf-8'
  res['Cache-Control'] = 'no-store'

  if req.request_method == 'GET'
    likes = LIKES_MUTEX.synchronize { load_likes }
    res.status = 200
    res.body = JSON.generate(likes)
  elsif req.request_method == 'POST'
    body = JSON.parse(req.body.to_s)
    guid = body['guid'].to_s.strip
    kind = body['kind'].to_s.strip
    delta = body['delta'].to_i >= 0 ? 1 : -1

    updated = LIKES_MUTEX.synchronize do
      likes = load_likes
      rec = likes[guid] || { 'total' => 0, 'fact' => 0, 'episode' => 0, 'tip' => 0 }
      rec['total'] = [0, rec['total'].to_i + delta].max
      case kind
      when 'fact'
        rec['fact'] = [0, rec['fact'].to_i + delta].max
      when 'tip'
        rec['tip'] = [0, rec['tip'].to_i + delta].max
      else
        rec['episode'] = [0, rec['episode'].to_i + delta].max
      end
      rec['updatedAt'] = now_ms
      likes[guid] = rec unless guid.empty?
      save_likes(likes)
      likes
    end
    res.status = 200
    res.body = JSON.generate(updated)
  else
    res.status = 405
    res.body = JSON.generate({ error: 'Method not allowed' })
  end
end

server.mount_proc '/api/rooms' do |req, res|
  res['Content-Type'] = 'application/json; charset=utf-8'
  res['Cache-Control'] = 'no-store'
  path_parts = req.path.sub(%r{^/api/rooms/?}, '').split('/')
  code = (path_parts[0] || '').upcase.gsub(/[^A-Z0-9]/, '')

  if req.request_method == 'GET' && !code.empty?
    room = ROOMS_MUTEX.synchronize { ROOMS[code] }
    if room
      res.status = 200
      res.body = JSON.generate(room)
    else
      res.status = 404
      res.body = JSON.generate({ error: 'Room not found' })
    end
  elsif %w[PUT POST].include?(req.request_method) && !code.empty?
    incoming = JSON.parse(req.body.to_s)
    saved = ROOMS_MUTEX.synchronize do
      ROOMS[code] = merge_room(ROOMS[code], incoming)
    end
    res.status = 200
    res.body = JSON.generate(saved)
  else
    res.status = 400
    res.body = JSON.generate({ error: 'Invalid room request' })
  end
end

trap('INT') { server.shutdown }
trap('TERM') { server.shutdown }

puts '============================================================'
puts '  Fun Facts Daily — Official Podcast Hub Server ☀️'
puts "  Local:  http://localhost:#{PORT}"
puts "  Wi-Fi:  #{LAN_URL}"
puts '  Press Ctrl+C to stop.'
puts '============================================================'

server.start
