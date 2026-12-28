import { connect } from "cloudflare:sockets";

/**
 * Xray panel for Cloudflare Workers
 * ---------------------------------
 * A self-contained, Workers-native counterpart to the Python panel in this
 * repository. It cannot run FastAPI/SQLite, so the data lives in a KV
 * namespace and the UI is rendered on the edge.
 *
 * Features
 *   * password login (cookie + HMAC signature, CSRF on every POST)
 *   * inbounds: VLESS / VMess / Trojan over WebSocket + TLS
 *   * clients: email + UUID (auto generated) + subscription token
 *   * share links that keep the public host as SNI/Host, plus per-IP variants
 *   * clean-IP list editable from the dashboard (paste IP Scanner output) or DEFAULT_IPS
 *   * one-click link to IP Scanner (github.com/Parsatech0/ip-scanner) to find clean IPs
 *   * /sub/<token> subscription (base64, importable by v2rayNG/Nekoray/…)
 *   * WebSocket relay to each inbound's `remote` (the same job as worker.js)
 *   * /health for uptime checks
 *
 * Bindings
 *   PANEL           KV namespace (state JSON)
 *   PANEL_PASSWORD  plain-text password (secret_text)
 *   PANEL_SECRET    random signing secret (secret_text)
 */

const IP_SCANNER_URL = "https://github.com/Parsatech0/ip-scanner";
const IP_SCANNER_DOWNLOAD_URL = "https://github.com/Parsatech0/ip-scanner/releases/latest";
const MAX_CLEAN_IPS = 512;

const DEFAULT_IPS = [
  ["162.159.230.52", "کلادفلر ۱"],
  ["172.65.176.112", "کلادفلر ۲"],
  ["198.41.193.215", "کلادفلر ۳"],
  ["172.64.186.39", "کلادفلر ۴"],
  ["162.159.92.115", "کلادفلر ۵"],
  ["172.65.179.239", "کلادفلر ۶"],
  ["162.159.15.11", "کلادفلر ۷"],
  ["108.162.194.154", "کلادفلر ۸"],
  ["172.64.232.97", "کلادفلر ۹"],
  ["172.64.235.22", "کلادفلر ۱۰"],
  ["172.64.48.251", "کلادفلر ۱۱"],
  ["172.65.42.15", "کلادفلر ۱۲"],
  ["162.159.9.77", "کلادفلر ۱۳"],
  ["162.159.9.79", "کلادفلر ۱۴"],
  ["162.159.8.40", "کلادفلر ۱۵"],
  ["172.64.186.252", "کلادفلر ۱۶"],
  ["108.162.195.190", "کلادفلر ۱۷"],
  ["104.19.202.162", "کلادفلر ۱۸"],
  ["104.18.40.237", "کلادفلر ۱۹"],
  ["198.41.193.244", "کلادفلر ۲۰"],
  ["162.159.159.78", "کلادفلر ۲۱"],
  ["172.65.204.59", "کلادفلر ۲۲"],
  ["104.17.156.104", "کلادفلر ۲۳"],
  ["104.16.231.130", "کلادفلر ۲۴"],
  ["104.17.88.147", "کلادفلر ۲۵"],
  ["104.20.32.198", "کلادفلر ۲۶"],
  ["172.64.231.249", "کلادفلر ۲۷"],
  ["104.17.95.51", "کلادفلر ۲۸"],
  ["104.19.56.223", "کلادفلر ۲۹"],
  ["104.16.106.107", "کلادفلر ۳۰"],
  ["104.19.206.92", "کلادفلر ۳۱"],
  ["104.21.54.164", "کلادفلر ۳۲"],
  ["104.25.20.65", "کلادفلر ۳۳"],
  ["104.19.244.229", "کلادفلر ۳۴"],
  ["104.25.41.116", "کلادفلر ۳۵"],
  ["104.18.144.170", "کلادفلر ۳۶"],
  ["172.67.153.208", "کلادفلر ۳۷"],
  ["104.21.42.24", "کلادفلر ۳۸"],
  ["104.18.144.75", "کلادفلر ۳۹"],
  ["104.17.147.185", "کلادفلر ۴۰"],
  ["104.25.105.80", "کلادفلر ۴۱"],
  ["162.159.38.191", "کلادفلر ۴۲"],
  ["104.20.15.121", "کلادفلر ۴۳"],
  ["104.19.17.89", "کلادفلر ۴۴"],
  ["104.17.22.123", "کلادفلر ۴۵"],
  ["104.21.19.35", "کلادفلر ۴۶"],
  ["104.16.131.38", "کلادفلر ۴۷"],
  ["104.19.208.137", "کلادفلر ۴۸"],
  ["104.20.38.119", "کلادفلر ۴۹"],
  ["104.24.190.31", "کلادفلر ۵۰"],
  ["104.19.195.196", "کلادفلر ۵۱"],
  ["104.27.196.56", "کلادفلر ۵۲"],
  ["104.16.6.1", "کلادفلر ۵۳"],
  ["104.16.196.233", "کلادفلر ۵۴"],
  ["104.18.202.229", "کلادفلر ۵۵"],
  ["104.24.83.155", "کلادفلر ۵۶"],
  ["104.25.13.118", "کلادفلر ۵۷"],
  ["104.18.252.41", "کلادفلر ۵۸"],
  ["104.16.236.12", "کلادفلر ۵۹"],
  ["172.66.41.114", "کلادفلر ۶۰"],
  ["198.41.213.204", "کلادفلر ۶۱"],
  ["104.18.203.142", "کلادفلر ۶۲"],
  ["104.25.242.0", "کلادفلر ۶۳"],
  ["172.66.142.203", "کلادفلر ۶۴"],
  ["172.67.230.10", "کلادفلر ۶۵"],
  ["104.25.89.49", "کلادفلر ۶۶"],
  ["104.17.38.201", "کلادفلر ۶۷"],
  ["104.27.6.126", "کلادفلر ۶۸"],
  ["104.16.143.105", "کلادفلر ۶۹"],
  ["104.16.155.41", "کلادفلر ۷۰"],
  ["172.66.132.122", "کلادفلر ۷۱"],
  ["104.16.167.110", "کلادفلر ۷۲"],
  ["104.25.75.130", "کلادفلر ۷۳"],
  ["104.17.59.215", "کلادفلر ۷۴"],
  ["172.66.164.114", "کلادفلر ۷۵"],
  ["104.21.10.38", "کلادفلر ۷۶"],
  ["104.19.53.164", "کلادفلر ۷۷"],
  ["172.67.72.83", "کلادفلر ۷۸"],
  ["104.19.59.211", "کلادفلر ۷۹"],
  ["104.24.196.196", "کلادفلر ۸۰"],
  ["104.25.205.35", "کلادفلر ۸۱"],
  ["104.16.67.159", "کلادفلر ۸۲"],
  ["104.24.190.153", "کلادفلر ۸۳"],
  ["104.18.61.204", "کلادفلر ۸۴"],
  ["104.19.166.135", "کلادفلر ۸۵"],
  ["104.16.91.116", "کلادفلر ۸۶"],
  ["104.19.192.61", "کلادفلر ۸۷"],
  ["104.18.147.206", "کلادفلر ۸۸"],
  ["104.25.148.223", "کلادفلر ۸۹"],
  ["104.25.56.138", "کلادفلر ۹۰"],
  ["104.16.225.216", "کلادفلر ۹۱"],
  ["104.24.249.61", "کلادفلر ۹۲"],
  ["104.17.109.91", "کلادفلر ۹۳"],
  ["104.24.211.142", "کلادفلر ۹۴"],
  ["104.18.172.192", "کلادفلر ۹۵"],
  ["104.21.36.255", "کلادفلر ۹۶"],
  ["104.24.81.4", "کلادفلر ۹۷"],
  ["172.67.216.197", "کلادفلر ۹۸"],
  ["104.24.251.53", "کلادفلر ۹۹"],
  ["104.24.6.182", "کلادفلر ۱۰۰"],
  ["172.67.113.12", "کلادفلر ۱۰۱"],
  ["172.64.150.190", "کلادفلر ۱۰۲"],
  ["104.16.123.214", "کلادفلر ۱۰۳"],
  ["104.20.63.39", "کلادفلر ۱۰۴"],
  ["172.64.90.120", "کلادفلر ۱۰۵"],
  ["104.27.40.84", "کلادفلر ۱۰۶"],
  ["104.16.111.50", "کلادفلر ۱۰۷"],
  ["104.19.65.86", "کلادفلر ۱۰۸"],
  ["172.66.131.29", "کلادفلر ۱۰۹"],
  ["104.16.73.122", "کلادفلر ۱۱۰"],
  ["162.159.130.214", "کلادفلر ۱۱۱"],
  ["104.17.106.57", "کلادفلر ۱۱۲"],
  ["104.21.91.84", "کلادفلر ۱۱۳"],
  ["104.20.56.223", "کلادفلر ۱۱۴"],
  ["104.27.202.41", "کلادفلر ۱۱۵"],
  ["104.18.237.150", "کلادفلر ۱۱۶"],
  ["104.18.184.244", "کلادفلر ۱۱۷"],
  ["104.24.182.55", "کلادفلر ۱۱۸"],
  ["104.25.90.41", "کلادفلر ۱۱۹"],
  ["104.20.15.141", "کلادفلر ۱۲۰"],
  ["104.17.114.188", "کلادفلر ۱۲۱"],
  ["104.25.217.114", "کلادفلر ۱۲۲"],
  ["104.25.169.132", "کلادفلر ۱۲۳"],
  ["104.24.27.114", "کلادفلر ۱۲۴"],
  ["104.16.184.238", "کلادفلر ۱۲۵"],
  ["104.25.32.95", "کلادفلر ۱۲۶"],
  ["104.25.138.10", "کلادفلر ۱۲۷"],
  ["104.25.24.123", "کلادفلر ۱۲۸"],
  ["104.24.79.77", "کلادفلر ۱۲۹"],
  ["104.20.6.212", "کلادفلر ۱۳۰"],
  ["104.24.177.169", "کلادفلر ۱۳۱"],
  ["104.16.90.147", "کلادفلر ۱۳۲"],
  ["104.25.178.21", "کلادفلر ۱۳۳"],
  ["104.18.77.2", "کلادفلر ۱۳۴"],
  ["104.16.179.68", "کلادفلر ۱۳۵"],
  ["198.41.209.194", "کلادفلر ۱۳۶"],
  ["104.17.29.232", "کلادفلر ۱۳۷"],
  ["104.17.71.180", "کلادفلر ۱۳۸"],
  ["104.25.242.251", "کلادفلر ۱۳۹"],
  ["104.16.246.2", "کلادفلر ۱۴۰"],
  ["104.21.117.165", "کلادفلر ۱۴۱"],
  ["104.27.110.42", "کلادفلر ۱۴۲"],
  ["104.21.39.73", "کلادفلر ۱۴۳"],
  ["104.25.247.172", "کلادفلر ۱۴۴"],
  ["104.19.150.83", "کلادفلر ۱۴۵"],
  ["104.21.42.245", "کلادفلر ۱۴۶"],
  ["104.16.52.196", "کلادفلر ۱۴۷"],
  ["104.19.123.92", "کلادفلر ۱۴۸"],
  ["104.17.174.63", "کلادفلر ۱۴۹"],
  ["172.64.155.146", "کلادفلر ۱۵۰"],
  ["104.21.25.97", "کلادفلر ۱۵۱"],
  ["104.17.72.54", "کلادفلر ۱۵۲"],
  ["104.18.250.66", "کلادفلر ۱۵۳"],
  ["104.24.131.213", "کلادفلر ۱۵۴"],
  ["104.26.3.216", "کلادفلر ۱۵۵"],
  ["104.19.252.32", "کلادفلر ۱۵۶"],
  ["172.67.174.197", "کلادفلر ۱۵۷"],
  ["104.18.182.67", "کلادفلر ۱۵۸"],
  ["104.17.250.81", "کلادفلر ۱۵۹"],
  ["104.21.198.244", "کلادفلر ۱۶۰"],
  ["104.25.243.55", "کلادفلر ۱۶۱"],
  ["172.65.56.228", "کلادفلر ۱۶۲"],
  ["104.16.124.81", "کلادفلر ۱۶۳"],
  ["172.64.146.21", "کلادفلر ۱۶۴"],
  ["198.41.206.45", "کلادفلر ۱۶۵"],
  ["104.19.192.241", "کلادفلر ۱۶۶"],
  ["104.24.75.138", "کلادفلر ۱۶۷"],
  ["104.17.211.126", "کلادفلر ۱۶۸"],
  ["104.17.141.222", "کلادفلر ۱۶۹"],
  ["104.24.240.197", "کلادفلر ۱۷۰"],
  ["172.64.148.204", "کلادفلر ۱۷۱"],
  ["104.19.67.5", "کلادفلر ۱۷۲"],
  ["104.18.248.2", "کلادفلر ۱۷۳"],
  ["104.25.131.204", "کلادفلر ۱۷۴"],
  ["104.27.53.208", "کلادفلر ۱۷۵"],
  ["104.24.132.154", "کلادفلر ۱۷۶"],
  ["172.67.192.224", "کلادفلر ۱۷۷"],
  ["104.19.248.171", "کلادفلر ۱۷۸"],
  ["104.16.119.55", "کلادفلر ۱۷۹"],
  ["104.17.238.81", "کلادفلر ۱۸۰"],
  ["104.25.234.140", "کلادفلر ۱۸۱"],
  ["104.21.123.146", "کلادفلر ۱۸۲"],
  ["104.18.96.208", "کلادفلر ۱۸۳"],
  ["172.67.226.224", "کلادفلر ۱۸۴"],
  ["104.25.75.20", "کلادفلر ۱۸۵"],
  ["172.67.206.153", "کلادفلر ۱۸۶"],
  ["172.67.239.43", "کلادفلر ۱۸۷"],
  ["104.17.132.20", "کلادفلر ۱۸۸"],
  ["104.25.18.43", "کلادفلر ۱۸۹"],
  ["104.27.105.211", "کلادفلر ۱۹۰"],
  ["104.27.49.55", "کلادفلر ۱۹۱"],
  ["172.67.149.38", "کلادفلر ۱۹۲"],
  ["104.26.15.250", "کلادفلر ۱۹۳"],
  ["104.16.33.214", "کلادفلر ۱۹۴"],
  ["104.18.27.16", "کلادفلر ۱۹۵"],
  ["104.27.69.239", "کلادفلر ۱۹۶"],
  ["104.24.92.140", "کلادفلر ۱۹۷"],
  ["104.18.70.155", "کلادفلر ۱۹۸"],
  ["104.27.122.169", "کلادفلر ۱۹۹"],
  ["104.19.32.56", "کلادفلر ۲۰۰"],
  ["104.17.192.204", "کلادفلر ۲۰۱"],
  ["104.25.153.226", "کلادفلر ۲۰۲"],
  ["104.24.190.94", "کلادفلر ۲۰۳"],
  ["104.18.0.115", "کلادفلر ۲۰۴"],
  ["104.16.116.181", "کلادفلر ۲۰۵"],
  ["104.27.206.233", "کلادفلر ۲۰۶"],
  ["104.16.114.164", "کلادفلر ۲۰۷"],
  ["104.19.41.29", "کلادفلر ۲۰۸"],
  ["104.24.37.29", "کلادفلر ۲۰۹"],
  ["104.24.38.242", "کلادفلر ۲۱۰"],
  ["172.67.208.104", "کلادفلر ۲۱۱"],
  ["104.27.90.47", "کلادفلر ۲۱۲"],
  ["104.25.247.183", "کلادفلر ۲۱۳"],
  ["104.24.39.111", "کلادفلر ۲۱۴"],
  ["104.24.132.101", "کلادفلر ۲۱۵"],
  ["104.25.240.247", "کلادفلر ۲۱۶"],
  ["104.16.95.42", "کلادفلر ۲۱۷"],
  ["104.18.200.255", "کلادفلر ۲۱۸"],
  ["172.67.187.79", "کلادفلر ۲۱۹"],
  ["104.25.16.95", "کلادفلر ۲۲۰"],
  ["104.21.63.90", "کلادفلر ۲۲۱"],
  ["104.24.135.14", "کلادفلر ۲۲۲"],
  ["104.17.47.18", "کلادفلر ۲۲۳"],
  ["104.27.47.204", "کلادفلر ۲۲۴"],
  ["104.25.227.74", "کلادفلر ۲۲۵"],
  ["104.19.93.86", "کلادفلر ۲۲۶"],
  ["104.21.79.86", "کلادفلر ۲۲۷"],
  ["104.27.203.113", "کلادفلر ۲۲۸"],
  ["104.21.123.52", "کلادفلر ۲۲۹"],
  ["141.101.115.122", "کلادفلر ۲۳۰"],
  ["104.25.4.233", "کلادفلر ۲۳۱"],
  ["104.16.157.71", "کلادفلر ۲۳۲"],
  ["172.67.213.193", "کلادفلر ۲۳۳"],
  ["104.21.22.89", "کلادفلر ۲۳۴"],
  ["104.17.68.31", "کلادفلر ۲۳۵"],
  ["104.24.204.247", "کلادفلر ۲۳۶"],
  ["104.17.51.50", "کلادفلر ۲۳۷"],
  ["172.67.171.33", "کلادفلر ۲۳۸"],
  ["104.18.205.254", "کلادفلر ۲۳۹"],
  ["104.25.26.56", "کلادفلر ۲۴۰"],
  ["104.16.227.162", "کلادفلر ۲۴۱"],
  ["104.25.167.109", "کلادفلر ۲۴۲"],
  ["104.25.71.212", "کلادفلر ۲۴۳"],
  ["172.67.148.97", "کلادفلر ۲۴۴"],
  ["104.19.93.141", "کلادفلر ۲۴۵"],
  ["104.18.159.108", "کلادفلر ۲۴۶"],
  ["104.20.19.145", "کلادفلر ۲۴۷"],
  ["104.19.183.247", "کلادفلر ۲۴۸"],
  ["104.24.68.72", "کلادفلر ۲۴۹"],
  ["104.19.9.65", "کلادفلر ۲۵۰"],
  ["104.19.226.144", "کلادفلر ۲۵۱"],
  ["104.16.188.228", "کلادفلر ۲۵۲"],
  ["104.16.95.219", "کلادفلر ۲۵۳"],
  ["104.17.9.232", "کلادفلر ۲۵۴"],
  ["104.18.207.135", "کلادفلر ۲۵۵"],
  ["198.41.217.41", "کلادفلر ۲۵۶"],
  ["104.18.173.199", "کلادفلر ۲۵۷"],
  ["172.66.206.242", "کلادفلر ۲۵۸"],
  ["172.67.225.251", "کلادفلر ۲۵۹"],
  ["162.159.134.238", "کلادفلر ۲۶۰"],
  ["104.18.137.39", "کلادفلر ۲۶۱"],
  ["104.27.42.14", "کلادفلر ۲۶۲"],
  ["172.66.214.39", "کلادفلر ۲۶۳"],
  ["104.18.236.131", "کلادفلر ۲۶۴"],
  ["104.25.82.42", "کلادفلر ۲۶۵"],
  ["104.21.207.106", "کلادفلر ۲۶۶"],
  ["104.25.23.230", "کلادفلر ۲۶۷"],
  ["104.17.28.161", "کلادفلر ۲۶۸"],
  ["172.65.177.130", "کلادفلر ۲۶۹"],
  ["172.66.193.172", "کلادفلر ۲۷۰"],
  ["104.18.103.234", "کلادفلر ۲۷۱"],
  ["104.19.6.148", "کلادفلر ۲۷۲"],
  ["162.159.81.253", "کلادفلر ۲۷۳"],
  ["104.16.32.136", "کلادفلر ۲۷۴"],
  ["162.159.95.5", "کلادفلر ۲۷۵"],
  ["172.66.143.206", "کلادفلر ۲۷۶"],
  ["104.19.82.97", "کلادفلر ۲۷۷"],
  ["104.19.224.60", "کلادفلر ۲۷۸"],
  ["172.67.186.25", "کلادفلر ۲۷۹"],
  ["104.19.6.118", "کلادفلر ۲۸۰"],
  ["104.24.41.131", "کلادفلر ۲۸۱"],
  ["104.24.54.148", "کلادفلر ۲۸۲"],
  ["162.159.9.156", "کلادفلر ۲۸۳"],
  ["104.17.57.97", "کلادفلر ۲۸۴"],
  ["104.18.151.121", "کلادفلر ۲۸۵"],
  ["104.27.54.4", "کلادفلر ۲۸۶"],
  ["104.24.245.153", "کلادفلر ۲۸۷"],
  ["104.18.154.88", "کلادفلر ۲۸۸"],
  ["104.16.167.187", "کلادفلر ۲۸۹"],
  ["104.19.188.35", "کلادفلر ۲۹۰"],
  ["104.26.11.246", "کلادفلر ۲۹۱"],
  ["104.18.16.247", "کلادفلر ۲۹۲"],
  ["104.17.100.21", "کلادفلر ۲۹۳"],
  ["104.21.38.152", "کلادفلر ۲۹۴"],
  ["104.16.217.102", "کلادفلر ۲۹۵"],
  ["104.25.32.42", "کلادفلر ۲۹۶"],
  ["104.18.135.139", "کلادفلر ۲۹۷"],
  ["104.19.98.136", "کلادفلر ۲۹۸"],
  ["104.17.64.219", "کلادفلر ۲۹۹"],
  ["104.16.148.17", "کلادفلر ۳۰۰"],
  ["172.64.144.188", "کلادفلر ۳۰۱"],
  ["104.21.105.187", "کلادفلر ۳۰۲"],
  ["104.24.164.87", "کلادفلر ۳۰۳"],
  ["104.27.18.64", "کلادفلر ۳۰۴"],
  ["104.24.65.163", "کلادفلر ۳۰۵"],
  ["104.18.94.6", "کلادفلر ۳۰۶"],
  ["172.64.69.225", "کلادفلر ۳۰۷"],
  ["104.16.176.217", "کلادفلر ۳۰۸"],
  ["104.19.239.49", "کلادفلر ۳۰۹"],
  ["104.17.52.114", "کلادفلر ۳۱۰"],
  ["104.18.144.127", "کلادفلر ۳۱۱"],
  ["104.21.27.95", "کلادفلر ۳۱۲"],
  ["172.65.171.22", "کلادفلر ۳۱۳"],
  ["104.27.25.236", "کلادفلر ۳۱۴"],
  ["172.67.222.207", "کلادفلر ۳۱۵"],
  ["104.19.38.14", "کلادفلر ۳۱۶"],
  ["172.66.201.249", "کلادفلر ۳۱۷"],
  ["172.65.239.242", "کلادفلر ۳۱۸"],
  ["104.24.1.231", "کلادفلر ۳۱۹"],
  ["172.67.73.26", "کلادفلر ۳۲۰"],
  ["198.41.209.103", "کلادفلر ۳۲۱"],
  ["172.65.59.173", "کلادفلر ۳۲۲"],
  ["104.16.159.40", "کلادفلر ۳۲۳"],
  ["104.16.117.198", "کلادفلر ۳۲۴"],
  ["104.27.5.96", "کلادفلر ۳۲۵"],
  ["104.24.138.194", "کلادفلر ۳۲۶"],
  ["104.17.62.114", "کلادفلر ۳۲۷"],
  ["104.19.205.136", "کلادفلر ۳۲۸"],
  ["104.19.105.173", "کلادفلر ۳۲۹"],
  ["172.67.197.36", "کلادفلر ۳۳۰"],
  ["104.19.51.18", "کلادفلر ۳۳۱"],
  ["104.24.43.220", "کلادفلر ۳۳۲"],
  ["104.17.63.252", "کلادفلر ۳۳۳"],
  ["104.21.96.47", "کلادفلر ۳۳۴"],
  ["104.19.113.182", "کلادفلر ۳۳۵"],
  ["104.18.52.251", "کلادفلر ۳۳۶"],
  ["104.16.129.79", "کلادفلر ۳۳۷"],
  ["104.25.158.199", "کلادفلر ۳۳۸"],
  ["172.67.232.24", "کلادفلر ۳۳۹"],
  ["162.159.244.43", "کلادفلر ۳۴۰"],
  ["104.25.69.155", "کلادفلر ۳۴۱"],
  ["104.16.84.104", "کلادفلر ۳۴۲"],
  ["104.17.158.48", "کلادفلر ۳۴۳"],
  ["104.25.118.171", "کلادفلر ۳۴۴"],
  ["104.21.85.209", "کلادفلر ۳۴۵"],
  ["104.24.80.51", "کلادفلر ۳۴۶"],
  ["104.19.192.65", "کلادفلر ۳۴۷"],
  ["104.24.202.101", "کلادفلر ۳۴۸"],
  ["104.19.134.153", "کلادفلر ۳۴۹"],
  ["172.64.72.137", "کلادفلر ۳۵۰"],
  ["104.25.185.10", "کلادفلر ۳۵۱"],
  ["104.18.25.182", "کلادفلر ۳۵۲"],
  ["104.17.138.189", "کلادفلر ۳۵۳"],
  ["104.25.91.23", "کلادفلر ۳۵۴"],
  ["172.64.155.24", "کلادفلر ۳۵۵"],
  ["104.18.133.182", "کلادفلر ۳۵۶"],
  ["104.18.102.179", "کلادفلر ۳۵۷"],
  ["104.24.47.125", "کلادفلر ۳۵۸"],
  ["172.66.40.109", "کلادفلر ۳۵۹"],
  ["104.27.87.86", "کلادفلر ۳۶۰"],
  ["104.24.32.201", "کلادفلر ۳۶۱"],
  ["104.16.49.16", "کلادفلر ۳۶۲"],
  ["172.66.42.62", "کلادفلر ۳۶۳"],
  ["104.24.172.177", "کلادفلر ۳۶۴"],
  ["104.19.65.221", "کلادفلر ۳۶۵"],
  ["104.24.50.3", "کلادفلر ۳۶۶"],
  ["104.17.155.128", "کلادفلر ۳۶۷"],
  ["172.67.103.36", "کلادفلر ۳۶۸"],
  ["104.25.206.190", "کلادفلر ۳۶۹"],
  ["104.16.89.98", "کلادفلر ۳۷۰"],
  ["104.25.52.129", "کلادفلر ۳۷۱"],
  ["104.25.125.252", "کلادفلر ۳۷۲"],
  ["104.24.213.66", "کلادفلر ۳۷۳"],
  ["104.16.203.244", "کلادفلر ۳۷۴"],
  ["104.18.249.163", "کلادفلر ۳۷۵"],
  ["172.67.245.53", "کلادفلر ۳۷۶"],
  ["104.16.236.228", "کلادفلر ۳۷۷"],
  ["104.18.59.66", "کلادفلر ۳۷۸"],
  ["104.16.239.129", "کلادفلر ۳۷۹"],
  ["104.17.29.94", "کلادفلر ۳۸۰"],
  ["104.19.254.183", "کلادفلر ۳۸۱"],
  ["104.19.64.138", "کلادفلر ۳۸۲"],
  ["104.16.163.82", "کلادفلر ۳۸۳"],
  ["104.16.140.121", "کلادفلر ۳۸۴"],
  ["172.67.99.176", "کلادفلر ۳۸۵"],
  ["162.159.237.173", "کلادفلر ۳۸۶"],
  ["104.19.95.74", "کلادفلر ۳۸۷"],
  ["104.27.76.242", "کلادفلر ۳۸۸"],
  ["104.25.23.159", "کلادفلر ۳۸۹"],
  ["104.17.91.76", "کلادفلر ۳۹۰"],
  ["104.16.12.50", "کلادفلر ۳۹۱"],
  ["104.16.194.32", "کلادفلر ۳۹۲"],
  ["104.24.25.134", "کلادفلر ۳۹۳"],
  ["104.17.2.67", "کلادفلر ۳۹۴"],
  ["104.17.185.192", "کلادفلر ۳۹۵"],
  ["104.18.159.209", "کلادفلر ۳۹۶"],
  ["104.24.10.186", "کلادفلر ۳۹۷"],
  ["104.18.30.185", "کلادفلر ۳۹۸"],
  ["104.16.154.117", "کلادفلر ۳۹۹"],
  ["172.67.162.55", "کلادفلر ۴۰۰"],
  ["104.16.87.152", "کلادفلر ۴۰۱"],
  ["104.16.156.84", "کلادفلر ۴۰۲"],
  ["104.18.169.219", "کلادفلر ۴۰۳"],
  ["172.67.133.172", "کلادفلر ۴۰۴"],
  ["104.16.153.132", "کلادفلر ۴۰۵"],
  ["172.66.155.15", "کلادفلر ۴۰۶"],
  ["172.67.225.1", "کلادفلر ۴۰۷"],
  ["172.66.193.164", "کلادفلر ۴۰۸"],
  ["172.66.129.236", "کلادفلر ۴۰۹"],
  ["104.27.61.176", "کلادفلر ۴۱۰"],
  ["162.159.130.36", "کلادفلر ۴۱۱"],
  ["104.16.148.172", "کلادفلر ۴۱۲"],
  ["104.16.113.2", "کلادفلر ۴۱۳"],
  ["104.16.143.123", "کلادفلر ۴۱۴"],
  ["172.66.172.107", "کلادفلر ۴۱۵"],
  ["172.67.140.62", "کلادفلر ۴۱۶"],
  ["104.16.127.100", "کلادفلر ۴۱۷"],
  ["104.16.132.229", "کلادفلر ۴۱۸"],
  ["104.17.3.81", "کلادفلر ۴۱۹"],
  ["104.18.32.7", "کلادفلر ۴۲۰"],
  ["188.114.96.3", "کلادفلر ۴۲۱"],
  ["162.158.10.10", "کلادفلر ۴۲۲"],
  ["2606:4700:3030::1", "IPv6"],
];

// Brand assets (white ink on transparent background) served from /logo.png.
const LOGO_PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAKAAAACgCAQAAAAhxq+mAAAobUlEQVR42u19d2BUVfb/OffNJCGFJIRilI4FEWQRC6LI2gELRbGtFLEXRGEt6+I3VPuqqIiICtKLoChFBEV6RzoESCC918lk2rv38/tjMjPvTVACJCG7v9z7h4aZ9+a9c8895XPKJaof9aN+1I/6UT/qR/2oH/WjftSP+lE//v8aXPM/Af9vMOoJfoakA5tXC/y/9o6Wmrt1gmBFRKGzmlwYbdXsrhWFn+YxwExUz4lV4D5BROEr79w+KSsJABz60Q0b/vl5RyJRK4LDsAs0WGCBZaH2X8T/YKIRrXdOsTlhGpmJyx8ja22REAxNC/q7un/ZUjMPLjCqzeMfXd6XyO0sKbSn667QJtHxkeHxl0ZP/i32lk9AdLqNDMK5KR2wBiUp5turu14WGZFf9NsB3kkeMHMdFyFgposb7piqA3pRzoZ3FnV/r11C67lXfP9g4i8uB1Ca/8WAWjIR4ra+kb+xIMsJoEzPP5H3y7KhFFK9qqwGthITaP7APl9GxRRlrX39vgXk8n3yWNuXx7d/yCpKM4o3K6dXxxARLBbSdI+XL3S3q1SHVFmpC3+defAcFhGvdX767QvvDBXGf3fYTy58YvTmTHDdNqkidn4DuOSGN4mYICAShFeEj7j85HacZigo6HDqZfm/vUoa+MwXGYJodKfULQBQVpyy+cCCvbMOLM7c6ywHgMRFHZtR3TWomIhGtk/eDKTuGNWBKEGYVcvKVxWgQ1Wi2ilGSc4XvSr0+RmKkAvjDs0HgLyjy0f1ak5MRNrTHdZ/UJwDKGxMIK12bYEzJOBHf89LBo7NpXCzvGEi+uouW9GfESyIojqQ/NM1ccHmeFX4b+FDtgKgIGlKX7PKXDqqLB/ITvz4muriwRrRwhGhljAi4e6gH6n0mavcZYuMUSROuxBKCNXspnH389TKr5pgunwsDHqVhaLwjn0iG0lsn/rsjwFplyDG68O+XHNl58HNLr26B+0UqLMELCtz2yheRmWEw222TJhiGkfE+f7/r4dgkuENrxz2+lpxNFjoj1Xst4OYwBTQSMQ0sFmD1oS8Y3tWgQJkGqvAwnZ8eZve0Y1DLm0SkVdWHe8qqpt4IKJDmSUZRA2veLND0CIzLPFXhYWTEsx/av0FroFF6U2u6v0ILMJE756RPVvf0Pb6dgM7DO3U+9ILm3M4K+P9rorRIonz9+3OYSBIPh4+ZksjbtDsmsg6bEj/nvn43ktubnzJzY/SXrb7NiCDMLHHlQ8SkfDokAGSMAuLl6KCjbKdiYUQnZ6Y9MuIzUZS3HT5kx83upAACzGU0Nl9aME17wqHrOBTqQlBpFSWrLxAbp0UkcXSWKuzBASza9+Pbfs2bdPx8XV5937MRb5Pxncf9FZcG1DmzsRVul1pvm3JIrSBCCHSODQ6rFHjyxtfpvmoKJSKvaj7440OFJUGfmHvkdy9Lbobf7P9q8uy7p7qs2uzSvVyoui2PeI25QU7PC3iQ+OInIW/l9dhjJGJQn4d7XADwLFVix5Y+7dNHZdc/+vYwnQAyNg/odtfXf7m9Sc2KJOedjq/6mfW5eO6ZOyHkh6pICGlG8g5PLoLUYIAE7WKSVwEuNWiIUQQPpZOEGCybHzLLYENb5Lgug0ltIzd/IG9vLJ5knFk3oC/MiHARB/fXpRiNnWSf2sfz0YKaqv/5XZJKX02jw78MfniUDAYTPzz8HI7VMrmxzoQgb1ojIWIPr0z9zhQmPvtnVS3sUkwU3TMyhHpe+3OipeEWxaXHvr+81uI/tK7YDCFrH9L6spkFa54ifxwFJjp5YuT1wM+CkoJWZzxdW8iMATT0BbHVwNA8urPbvLfWfv+vqy9AHBwxmVRXFcNaSMJiT7o8tuLe+ac2JF26Pi6rZN+fvDO+Cp4Fsz08CVp28zeXf6RBy8XfvsPTPzj0/YSSPhIqAP7FwyKA3uN92/65CUDQN6JlG+SX935xIk3MuaVFALSCRyYRmFn4yKeJ0C/W6NJ7aa3H9+KwomIFmpVcmfEgiddDsM2Vrra8ymF+O6ZIATd0izxJwBSVdBY6o6y2Y/4uVjMHJh5xMfGZZ4ApwLFeV/3JvpvQFfZiAIzQUuoot3JdEuzAz8Afv5SQFHWh7cF+BeCaEb/klw/BSEVcGLDE80DBu771+2YmXvCCyFASk/F3XRg7/xujeo46SAqZgWgDgs0/79VZfK3A0rzA+SBrnBiKcWKCuEPFkRRB2aadI1SWPqSj7WYiOLD37t+1egD8woSfdISUIB06XMfrtPkq5btEbrjGy+/eDkIqqx02eMB7QlBNP6mgpNmfV1wfNDlPgUReIppA0pyzLx6cv3dLbmuxoWZYJ12cfcLQyLUGdr7LDw+0x5l1riBbfoK+J5S6cKSsTVh0DfHldfjYAZCN43r9gobFgy07ePrX4POfoABLICog5PaDxEmAbLylT4fkaqD8D64VdiK4WmJEtU7FCA9WDuarEZz5vlO2fvNXyrL+/dNbNL1EET/uqHghIlXVf7xwVfUQWOGiejr+20lADxwnePUzSSUEir/xDvXmt7asuwVt9FmVB55dB5FgskM5YZueMcjzaTeOYlC6qA5PaR10u8APAo1MCSwbXKTSOOCDW6XtC6gryGBsuLZDxqdOK9UHtYxfZ/RMIIqzXztRj5jxLum+U+seE3XZY1Qz7uNHWWf9TH9Ii8ZVu6A8pFG6gopq3vEsxl2ZRLLXvZIwyaWujo6l8LPFPGuYR/45c65h72BobOblf+h8ji6Ir6xT3qBme5ptn9JwK2DgnLINS9VdhkfaXX8NzOvluRO70d1hgcZTJZN70p1LvQ7BdPJIH5WHrnw6YA5w0Q0o3+R0aTWgbRd/+pQGTCYN7TcjgAX6kDS8vZxWt0AFrx2WWFqFSJGf7FFJXTo8FRMGZB9ppvm7ruxrc8zBjPFRe2Z5lF+paOkBDZM6Go1EgZM1L/p/kVG/0YqW8mPj50LMlONgKpQpMU3O7E2W+jKpCYFhYnTbxLlcUFCh5uV8kCvYK6IiFbR7SPjI0II/jAKiGIuf29Y94QxGMsEBgTb1s2+6NbGbcgbrWIiUpc/+uBy3hLI42AwfZ973+zmPWKaKiUEkWDSIxteOXTYb5xytqH26mVd7ZGGy7hUme/anGOscaf9HSfS9ExFinQCSVI+b2RgowHNm3Rp9UCrG6yaPzCiSJSkvPfQO1ulN5jEYLZsH9t5ZIjV/06KxI6pr/xznd0YsQNd3XDGlI4Pky8sCKU8cv2oOybXGYOaTzHP5EpBggRpFdPHuOPbbf3E4UdnFKDr+pFvAhoUQtDgK7L+CJgpCpCO0o96V1ZzSx+1FRq2sQc4uLBfXB2JiYDH8Bj/X4tMtBuIMae9fgzMGwM0hscwKU6a/uY81eUFq0YgZlKsifi+s5fxEi8BWUHw4Qem3/p2WLh3qzORCIu6+4X3t2cWkGEfM/Ye7pYbGeuPTAtC2EUtYqigdpO2mIjo3qgRMfdGdQ2nMAohS9VCpExMXuDdjL2cDhYjeqTVsV8MGLQHSFp+zQXsR2eYul2U/KtZJ7nc800qAkw0s19RtoEDdWD/wltrnQPRM+a1QR0ejYyxl7iLy4ucNnepXuop08ulXZWz0+LSnOHuEF1z5XvK3DmedHeKe5eeqJMO3Z/3V/UFxwMKglP6z2x2TVS0hMZEQiN1Ua+xA/pM8Yk3MGesmfJI14iGAakRYr15eNdftVSvigBriI3ucn9MM1IQTEQKgsudx3789az5z3J27HdnwzETr3uOiOh0S2d3OIudxe4iR5Es9dhkGcpgZ4fmDHVa3eFut8tWXlqe5v4j8z95f/kGGMNMM1f/bUtUb9aVEKQYKlTr9PiIXznR+/JMRO+svvanzo8aovCI6Thp6I0TfAum6JNbWtxGkKz51JGWvDhhOZOqxYQ3Qdr8px0OSK/JXBFalFJKrxGnS13qUjcbcn82ylRBQV7OitfJWhU/Z2a/vFTz9ZsnXBxq3P9v31SYAuU3vSVQkPTSVYIgwOCBFxxc5t22FeAE8lO/urVWI3QJgmlkl5yDVbeNpZJSSqlLXXqkB27plm7prsBb3PBA2XOXDCRx2pdgMFm+ezB5S35ucWFpSWlxSbGt8OThEZcbv9Mq7Pe3dD8BFaR0e/Z9TmHecOfi5x026TPKFaRL3/oOWc/FlbOcsbeLj2OHvty0QxWyg3wYaZC1aXpaKCjeN3vA96xOC2ODSej3L3h/e7uW3JBDobEEIqDnGlNrhHPV7Na3trrWayozgayWlvfN+IlXEr3W6bonwyKpwk5VJETRnmnfah4StRjpIPruKXuZ2W81ggB/igD8KTyVtmPE5cEJa3/JhaejMv/0ZJnNaOkpHFpIMWTdOEkqBCAHlNuXPlurUAIE0RtX5RwwIBpn5Pcq74ZWfrhBArbCxYPP7CUShFeeiQpzqHI8+sqmh74zGDwKsDtXPv/Zw/YC8/Oc/JlqE0gAC2oZu3e20bX3/sfusBXZiu3lDrdDd0qn8pya2U7Bmk614z0Krd50WzDRF70KUw3LrIDyorJ882qW5X9w+7mrjzORgaz4swfb3eO3GYjA5HKfXJbxa1GJRqENwkNFqDVUWC1Rzbo17WY16VWv4VWuSxd0QLMKK8hZcHLeNW+TS1arCTGGQbyu6+K/vWDxec9M1CAmKNWTDy/454ZzXznLGaRqqAlXdR0e0ZAkaRVPoTwiceEz/9ySG/zt1ROadlPwcxYIQpTaMtfkrndlOt0ahUSENgROnhiyjp3VXXIwVo0RwvH11//39/i/sV/VwYicgCn32NdT2Inaq9sDX9tw6zQZwH0BCaSuf6mtIFgXatDWWrwT4qPrcw+bEGIJZO5f9nifC06RIMs1JK211SPdjlMLaak8avlIsnCtlv3SzMEOmwHYlFAl6dPuIUJQ7LdT7M6ZAXTYm+mXufM/NxMR+cgMCzRY1lpq6sEThKDb26RvOaUw1oFjq//RnGsXOniqfdp2Q6KFgnJj6wdkNcW+iIlowZMuJ5QyqN78o+/fQmeQGVNNqkSsfEVXpzCclM22aKBZfdzSrEOjGotzgMEUtuFDc1gayNh0cyuuVEjzQufgQHe5feHTQUHGWgpwjb3BnluJfjqw96u4KGGMqVhWj1019vTO5Blvg0Cx6NR+ZYXmsiJb/pS+QfYba0SRu74MJvTBeRR5HjIAmKh/82NrzEJQSiAvaXL3AP8lCKI3e5Rk2ov+3b06fWL2S7bYro3f6Ja60WxDKWyfRKHmsCEEidmDHDaz4M5PGt7lfKXTtorZO8v4NFJBul1bxpII5Blq1Cl2/1wAODyPoqor7ZLBRHe0OPBU4sdHFh75KXNfhbPmH2nbB7Q1l3GBmR6/PH27iXzSoy8fVZNtBf56tIzdMzt4P6RtHtLakOkqSCwZ5rBDAc7yWQ9Xi2MHZiLLqkczNkmT6A2oD7ttxgPmlQKDKXznJLdHGvU0jq7sH8/nLUliYJsTG83y2FGyZIgxQU7QC+3TtgGQUimk/3ZdM/A5qroEwUThv/+7rBQAnCW5KVlHCzPcngA4BWz/9PYI06ZkMNHMgSV5Jg9UFedP63O+ti+Y6L077CVmFXJkEUVCkPAveui2d90eSK+tancuf+Y0KfBV2ry8/BmbDXCWn9j248hPenze5Ytb107MStSV14bylrEGh6xfapv0ewCq9BYebP9PzzBx/lI8w7dONpOvNGtiD3NGw5d35vt9ZqkDKctaxp5TRTuYaFzn9H2Aw7Hz60EtAy5DwtXHV+sKqtyz+tlgrmKikPVvK4OZCB1I2z6qw3njP0E0pa8t35SNhTXjyd90Akx0T7ODPxrwaR0qfctdbc/lmZmJtA1jnQo49MPtTX21kN77JVyVsQcozlvYP+gnmOizPoWZJjMb5fZlT9W+9RcwTR6+JHWTmXyZfzzb1hweXDrc4Qx8R+oKibMpQpw9AcFENzZJ/AmwFc2+myoVS6961e0G/nibNDP9+jc/utqIEUqpq0MzKfqcBfLZiyFtwxinx4/tKildzjmDzV9742+Z+825WqX5swec06KDiUZ3OrkNSFw1rJUZ/WVimtwz66jC3pmx0Qb3W1DIqtGmvDsF5B976zpxntLGEgRTm2YZawMJ6lICB797qnFAO4CvjNg62ZzHoKuD31KEObP1LOqF48K1cCK94BebGehRDEovcBQwaZFdwnwoEJjUxBuuecoSWDWA3Y6dk9/YLv1F0LUuAaljuIgkeH9eKUHFGRu/+DJf+QLSzHjqto4P+zNwiEGiLG3+58JOTBXZNv6QP58RAZ1u5SbiiPZhQV8EUXR4aDgRuQ9LP+aB65rd/3JsiwCxwUwn1jwxE3S+Uu7GgGlvsT2dWDCIIAji6LzvN/hluRC466I+L0TEUmDZ2ePZNW38Dv+ig8GKFSvGmSQAMNHQFkfXADkmf9H32ZJh5aXA3k/JykTsNXlWjnQ4zXGk4szxN9J5zX6HIFr8WFkJIJWUQPr24QF7gMEkVr7qchsQIwApm7tdxP4Kl2sumNpv7dg9n26aOHVgz+ZUZVeemSh012RAYfN/KIQqwtEJAoKoR/yhHwGH5zdvdihDEL3TPT/JqD6g3GrF62YlQw26NeBal4LdLkr51ftk5eU/P0vk65oFQTShW0GS0eYCHLZpA3zVff2bb3zHluV2ez/xuJ35Wz4c1LKKxo23zrEwHSgrWfGc0YvtFLvlI5cbOLlheDvvTwlqH3doAYxPIoFjqwdeZLpf2Kq3t7zl5dba5cEZD5cVSwV1/EdqFMhm1Sg2eu+3EoakdAXs/uayKK/NMKFbyqaK8lw4pMvXNG3XOzdWyU8GM1H4lg/dHsBu2/3Rjzf2uYCiX2y5pvfBRR4dKLNVFFsxBIllz5WVSmMahSrKmXK7gd2Z6OM+ZUUl6c9fXbs62VvyfWAeUJoz6Q5TiSIvHFxW5E0C9i16/vFxXSv6HXVJ2wUARfmJC7aN3jJy278PzinMBICcwwnXctVIKGhI6z0LXDoAFOQf//no/OQN3jZ2ZWVrx1I42JuGMa5rxkGj8yZ1l75uTEUSRYVA6NsieTXg1g9ModAzNRDOnYQTe2af2P2JubJp6CUnNpriNbrL8/M/yQpmuq2CNzP+WDokypc1Fb1oYMoWqYBD87tGV8nIBhONarPls8J8Y2qQR88+uXyU7xbgXg23f6UbE+glcPK311oLI1QZsnq0t2akMOPDW2q9pIXvDv+q31PthKEggkLWjXU5pW7M009e/VpL71PPurcoGzI3aepd3uLctRZogoje7ZmxF6q86PsHq9gnBkx0WdTce3fPS9mfk5R3MuvYiV2bPpnejSwBR3veUIcxwUNCFWd+da+5nndiz6JUL2961OGpFCrOj2fMpqZUJwP8pyuo4vz591U8tXXnJF0BGxOIIQK18dCIlo90OoD9n1W5eZ738oGRH7X++JrPe0zq8k5zCjU2kX3pivSdwSGm7YYQU4JgurhJ4g/e70gdyDry7tW1Dy2YUz86xf4xJzjcum9a13Cv+ri96aEfgNyUqTdWhoon/C1tN9SRZXfGV/kdTpV14tcODbZ8Goz0pm66vY0/RchrIb5YZvfihwrQpdr6/HntlMFEc4c4y40IP5Bz8I2rvMYa0RNtjq4Bkn5/5ZLKFvBDFx5ZBiRvHNk++B3EX4XjwGBfTjOx1yZPEETTenceFNgaIOKy/OXvrT4BMVb5XKUJ13R9LiJcKW8vIgXBljAiDeetBByDLr3xmdAGATia2KUfnPnWbgivh2dlYiK2hlaOVjM01qqtF0eXC5PXBKdQbvuYQvwcyoJ6xuyeHggESAlVmD+nz/njwARBIesmBAfGUlY3a8oVSpGoZ+ODS6AKs+fcJoI4EPzhDVmHoY4sveVcWzdCEM/5R3mZMiFtqVvvaROQG2DixY+VFfpUtPJmws/qGXO+ypvBROP/XpRmcjmVvXjyPT5yeONA2z+QADZNNKULMARpv45xu4G9k8h6bh1YvUjbRKfbLwEVZFnp1/ebCTOqQ+pOc35e9sH3rztv/MfgVjGH5yqYffadn1OYuQBiau+8VKiSrOkPEWnkRWM0Ivr07oJkqJK87/qd8ztAEM8fbPfFfpVUwNZJXcNNt22w4UOPNKU3Fs4ZfN6KShmCaPpDZYUG8ikg5+gzHTlIOLWNPjgHAIqzVwz3drkhogYrns0/CQD7p/eMPGdDLEEw3d4mY1vADE3ZPuJyc6Bmcj9bkTmYc+InirKcp+2bIJjubnlyrUKg0RaURy4dTibkGUxE0ftne0t4nE7boSPfbBx3fFbpPocTAFLXv3pFtewhMNFPI1xurxlgsy161HBbJurbOnmtwVRQgMM+5x/nkf+YxOpXyp3GDjTA4WUDL6j8XnMeKsoBDO2kfHm07uOrXq+urqtgogFt07cC8Ohy92cUYVIflt/Hy6C0aEfuQ1dUOYm8BtTH6C4ZBww+uwSKCmbdZd4QYKYX2iSt83+vYru7UFqcvmXdmF7Nq1GCV6SwOYDMXRM7sjFNgj68oygr2MR2Zl7dgs8bAZs32PiRHsisUNDdatuH1ICDI4vWVW+6dLOczNq9/f+WDRp2WQ3Y9A9dmLzaaTemSSQIQfc0S/xRmnWdApxZPdqcn5NEKtLNM83gVdbetztXVgbv9sw/adjmEijN9DVRrpHg7PSHNn1qiGExmLTVL7ucUAjqzlKe/3K387OFmQY22fedseWTVOVlP7/g1czGgGO3RnvmmluiuOWuSRQC61RrjTw5uFfD/k3ZtNYTrs48AGMOdcUTOZ3fP3euGSdnS8EfXnaVS3+DPCggaUXPxuZ4NZho5mPOcmNgAsg7MOjymgeBDUBlo4a7p+tKVs6plQqZqyiqdqEsbwTuk7uKMsyrWZL16e1miyBBEA1pn7krqH7FseSZGrcczFb8/MG2YnOgJiBNbLlT+tTs46CiegkCGio6XHzWKzsxOEt/56RWYdDWWnyF3mstGlGDzf/xKHOM7tiKqLhadTxfuSxlq8FUMCsSCSQtjouquQ5Ble7L41v88lJxRjD5snZTfOWrFz9tLzUtvbLlvv/3qlLPUh2Pf0nI3U+2vI68jqO/A54vtC5ZQ5OeU/vwAoiaKGsBMz68ovc1egy5I+xW5Q4patX0rhZXVe43r5cduCc8p0z3ON2y1CNlZGjDML3bxc+ERxH8XZEVxB/fvrK11ipwvLKmNNvIc1K53aZOaR4gacXjzWqkrIaJ59yXceBU5QynLnn0oNRdbC/Iz88pLnEEF0xKIH3nyEtrNZHxoQuP/WLuuOssWfP+0R88nkDujtQdtpVP14xQef+mvFTAW8AtvdMtT1kpLyVc8JhOM5HSY4iLKSnL7AuHUq21I2NBpC17zWno1qYAHPyOIsZel7nfAGnpwImNr7c9FQnPtL+Mmf3vjD/8k0n6VrHkFlLKIC5VUgIH5zwSW2uHtUAQJXTLTzbvgqKUN7oJIsv68U5PAHjVdV3/+bXTRwXPZO3BRN+/5KqmZntSAtlHP6jWapHTHTtGFHtwthce93dq0Re/SLxQY3qxY9YecyPj7MTXOpnv8XzcN1dN6zqj61ddvrziu7afNyVL1R8/QRAN65i935tjHzxP3ykuqGGchHLKTaNrL6uWIYi/f6KsxJzlefinXk0qYnramjcM2DWggHXvdLUa47RTexcbsMPck7+/ndC6iiRkcNfw3Z+cZZO44CkhgeM/d42vNdgDgujFjhm7TeRTRVkf3+olTYJgeviSjB3m7V2S++q1xibFN8b+8S0AT4AZEle+2LIqXkuCIHq4fdLWkqKigpLikpLS0hJbaVmp3WYvK7c5ypx2p91ld5e7HR6H7tSd0qmcyqXcyqN0yFOoaB1p+7649cz5j88+THhRg+/f7vy8Jlh4j+dhBbHtvesT4PIehAtmXvpi7/fMlev7v7zyRbi9gUQm0Dd9+k2LjVfwHqFCUhe7J1w/Dqc91ZAJNCTm5iubNCSyCiU0jVlo0IQQmhJshdAEQgRpIWTRWIVA05isbBEkrCKECBYRKgQLSwPSiFmUJu+e9/TGWjtvjono/euyEs1NbLIT37/OAFwJpjtbn9xg3jpleW/29GfJMLhD5K6pyu8H6DqQuvW5i6sd/vI2hAuhMAqjcIqiKIppH9c+rmvj/vGDL/pH86EtKLxWg15MRHPvLcpWpjZyxxZTdJDDxvOfdruMJNTVsbnUINC2jujTv+clGVAc3eVc9WJV5eBCf538Wgu8hdwWaP4p/D4ye5vpeeepjCZRtWMSqsuVU8zIyHEUxTQLNJYjssb2bcglptx+LFje9b6Lb6/o9UWKNL7gtik38wqvW8cQNHzLtT9Fj7ByhePFIaGdnnx7E+8SdNpmFHhAVllEcXC/szEclFktiWoV660oJtUDZkpp8ZKBlXlnwRBHuSEfVALJSyjKyINvds06ZEaDE1eO6lCBsmjeoyV9s6J1nmGeiyV+Hocgoln9TZ34PMD+Gd1NNbdMRP2bHvjesEUlVEneogfIIAfJ8vs4l25uK5O6c36/rtGnPXakQrhVFCVohrMjDJt5oWERqhvY5bOPt45TbaKXfn75wxp8vfiIyvJ/GDpkhbEXHxNo/kN3TYls6E9l0smStOylx34q8GrrBDFODe3w1twLOhvQExA71ckfPGtF6tHso7Z0Z4n01nyk62mKiKgc2W6S/nkGrwuqEwQkgmD11b33T42+wNfSVSpN7Jn71nOLSo11IwJ94yZ8fsUD3nZg3n4z9rK1L94z03feOpi1ZaN6TdAspkY9REzkppJ0d6FeTh5vFQ/cFR1+QS7o7CGdPSzZw1LThYeUVbdI6G6Ho9xebnPaHA5HqTPfXeAsdqW4jriPuUkf4vjWWUd2Mfjihvtn6UaPSDpKv7insryc1b8oJxAbkzpwdPmQCwLJo0z92qVuqdQ4zyPdOOtDIewodRYXF+bkpeUl5RzO2pe9I2tT9voDswZedr6i1Kf0Rib1Kskxu2uHvusUa+TtBCGobfT+WQGcWkHqLsdic/Gf+O5ZX21GEBm9vQcrmjpK0/R1IzR0JPROzymO4AUAHJr5aETdOZCKBVHUnhlBjV9dU4IKYiGIvuhVlG6GFo79+tCFRlnSt8WxX04ZVTnbpuiG3prQpS490HP3DWhfZ/jP55FOvLUkqDtL8i8Uy6ZWVYIoYu/Xyhysw7zHzXebP7i8/MzaD54ZSV2epcPr2oF8TESR26aaEUuXY0ZQ/wsIooSbvDn7AeA1fUvP5oa8JOrV5MBiwylKxuMITAMV88/gq1OugQJOrLq0MdW1M2zARBN7FKWbmz2l/Hpp40CpgK8CavunwVD7kmcC8DkT0ZyBpQVBuQ1nA1NJ09bVoUsdKModf0sdNaqbN1j/sUGRSCiHfckwIlhgCdRbMI26Lj/JlDejsnff0YKJ/Kcy3Bi7b05wf0y3Iz8z50RuSk56bkZedn5OQW5hfmFBYVFxSUlpqc1mt5fbHQ6nw+30uHSP9KhTSwC7+5d/U0j1c1+1NMXJcGxd0P7uJu0qPF5BKiy825NDd/B+X9iRiEG8dM+9i256zbj94zqPuv+XjyucYIC5aOec5n+PjffZjEppIm3bxrdD88KEEqSFaUpIi0WDpqxssViUVYRoVli1EBGihXCoJYxCrGGWMG6ghVrDtTBLuLAKhiwvSv950pfsRh1lQe4QsuEdGJPIlO4pSbJvOvDxU52MAvONq7ITjV6vQu4ffVuzob4kPnzPl4YMLwlVmj25e5V8SwuFUBiFx0V1jR7Y6KnG/2r27oVTW85uNa/17FZvxPuPyaA6ehzuhKvS951CAaA8d+vbDRtVPDwP1FaPMXf3cOnr3wikHkEQvdsj31DNKyWwZ/atcdAWapWAqgpoIQBS/SUAy3X7JENtwxi37uVBpyw4kbEja09JjpdKhxb0iPe1T0nomPaHOdyZveep9gEeFEShmz9wGzWpcjqNx1D99Rkc3gLxyrPOH4ZLNPf+ojwoIHv/1nHv3vqPy0Z2mfOP/bOL8wEPdnzW3Aeiil9ec3tkoMGlcqnNCSSMPPhC55yD5ljK4cXRsVzlpn3QwBpBwALx3wFyMVP3qN1f6ABSN3xwo+GT8JUjizIAW8H8gUTevLwRlyVvMVRM6kD2gdGd2djTQFs12mNySTz6rEerkC/ACDQb8Gl/DXWfhGCiST1zkoC84xN7ept9gsELNUFkWTfB7QYSZ1O48J5zrq1+2WGXgTomKbFuLIUYDzobdGn6DrMRnLmtR4vTNPLxErjpjsEZ76VMTf467ZMjI0d1JBKE/wYu/O1VtwfY9RGFGLcNGPzqFWnboVJ3/etK799Mg1omrQGgV5wGoUNlHx3XxaQkxeLhHo85b+D3/yMBxikwaXBF1znL8sGZG2wGSCLn4J4JkU3ov4CE1u2fAk7PxicqZb9zs4jtXwEFWQvv8r4IBPE3AwozzNr697cp1HhZ0CF6CijNnDOYwv7iGaK2vGW3AYDLXpRRmGIvggJ0HF86uF3NpXdWV3dJC4cSyotz84LWGkQ5LtiIrJGRUYGzm4cti2l6xYOR0VooWy1WYsEter568XsHA5fNTek388JuDcJ8oSZQVPz9U+4fX5qSl2Qrdtpd5eVlbrvD4XA6nR6nq1xa77y/81NhYe7y7AOHV6Xt8DiaXNaxT8vu4THt7v23e8/znFszMd/qIqCUTuKQ8MiGlY7JYLKKcCJ3eandfwQGkXvAF13ndYxtHBneICzMYiGyatnF5qTJWSs7/HxFf1/fdCaikHBq2bhl4x4VzdEJRCCAGASwRSNyOPbN+Oj9BSeJiGhNqzmThvR4qVHrtvdP3tnjPQ3EhDqrh9e+ruvAzg9IM8tAQc9fmrRJqrTdo8+oGa0XWigpMOX9/+VZGwrAnukUFIhaMMyWB5zc+vyldVgSMhFNvjknCTIncXx3Ilh8WhiC+OfXnA7g6DyKPKU38CdBSTBT1+h9MySqiM1IID/13auNqggMvi167zzA7ljxaF1WJcx0W7QXmU757cWORERaxYkF3w0tToWyF/846ExrRbwVvAVpwbUnf0I/D7Drq4sbVj49Z/WLTgewZXQ1nfxec5bgZzdlHQGA3ANb//lwe2pIcZNvPjLFlgdI7P4mLuqM2zEKcHz47ikeJSWUqgIBt701UONKjTJm9y1IU9j6zvlrx1zl3vWzH8xJAgCHLE0q21u23+sLSySueu7iszFnIYjGXpdxqEo72APs/CC4nbsgogUPFGUDmyaS4Drvj/DnvY+vKy83vlhR1q5pj7U920AOmPjLu4/8nJdUnGkrsJe6yl26+lMZmLiif7xJSjCYxMZxUgLrX64ZNKva79mr+fAH294Q2cwSRbqzsCR18w/P/Uzuc7PB2kYPaR93QXhEeHiDyIiGYeGhYSKEBWsWjYSwsIXI2jD+2og4h+unxx6cBx7DY8AEIsFy2GVvftO6e2H20sHDVqMWD987txEyoO0rV7/c+cqmtWICaKRR7Mb3XW6otF0f3uBVYV7w7Mqmu7/xSODAvA6N6L/DJyZ/2+RT9z86t2M5TjWZIJhevjhpHQBk7Vv75AttyEJEsT/ekfi9RwcKs85nz5qzJGKtgpgMJprWJ/MoADhU6uaTM9KmJf9YXAgApUXLR5C1DgXT6+iSCeLpvZI2O12m1HGVnbzk2WYRNVfoyP9DJGTGv9vdMqhNn8imoaEkPE57SfaWrdNHbGeFGvOC+X+KC5lB2htNG7dtdJEQxbkFyXOyjruYUIdBhDroEf1p0776cTaV9PWjftSP+lE/6kf9qB/1o37Uj/pRP+pH/aje8f8AbiQtRhqhu3YAAAAASUVORK5CYII=";
const FAVICON_PNG =
  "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";

// Panel emblem: a hexagonal shield with an X (Xray) and a live node.
const PANEL_ICON = `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
<defs><linearGradient id="pg" x1="9" y1="7" x2="55" y2="57" gradientUnits="userSpaceOnUse">
<stop stop-color="#a5f3fc"/><stop offset=".55" stop-color="#5eead4"/><stop offset="1" stop-color="#2dd4bf"/>
</linearGradient></defs>
<path d="M32 5.6 53.4 18v28L32 58.4 10.6 46V18L32 5.6Z" stroke="url(#pg)" stroke-width="2.8" stroke-linejoin="round" fill="rgba(45,212,191,.08)"/>
<path d="M23.5 22.5 40.5 41.5M40.5 22.5 23.5 41.5" stroke="url(#pg)" stroke-width="4.6" stroke-linecap="round"/>
<circle cx="32" cy="32" r="3.1" fill="url(#pg)"/>
<circle cx="49.5" cy="15.5" r="2.7" fill="#67e8f9"/>
</svg>`;

const SESSION_TTL = 7 * 24 * 60 * 60 * 1000; // 7 days
const PUBLIC_PORT = 443;
const DAY_MS = 24 * 60 * 60 * 1000;
const GB_BYTES = 1024 * 1024 * 1024;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    try {
      // WebSocket upgrades are always relayed, never rendered.
      if ((request.headers.get("Upgrade") || "").toLowerCase() === "websocket") {
        return await relay(request, env, url, ctx);
      }

      // Static assets, login and logout do not need KV, so they keep working
      // even if the KV daily quota is exhausted.
      if (url.pathname === "/icon.svg") {
        return new Response(PANEL_ICON, {
          headers: {
            "content-type": "image/svg+xml; charset=utf-8",
            "cache-control": "public, max-age=604800, immutable",
          },
        });
      }

      if (url.pathname === "/logo.png" || url.pathname === "/favicon.png") {
        return png(url.pathname === "/favicon.png" ? FAVICON_PNG : LOGO_PNG);
      }

      if (url.pathname === "/login") {
        if (request.method === "GET") return withCors(html(renderLogin("")));
        return login(request, env);
      }
      if (url.pathname === "/logout") {
        return redirect("/", { "set-cookie": clearCookie() });
      }

      let state = await loadState(env);
      const session = await readSession(request, env);
      if (ctx && typeof ctx.waitUntil === "function") {
        try {
          ctx.waitUntil(flushUsage(env));
        } catch {}
      }

      if (url.pathname === "/health" || url.pathname === "/healthz") {
        return withCors(json({
          ok: true,
          panel: "xray-panel",
          inbounds: state.inbounds.length,
          clients: countClients(state),
          activeClients: countActiveClients(state),
          time: new Date().toISOString(),
        }));
      }

    const subMatch = url.pathname.match(/^\/sub\/([A-Za-z0-9_-]{8,64})(?:\/(view|ips))?$/);
    if (subMatch) {
      return subscription(state, request, subMatch[1], subMatch[2] || "");
    }

    if (!session) {
      if (request.method !== "GET") return json({ ok: false, error: "unauthorized" }, 401);
      return redirect("/login");
    }
    const csrf = await makeCsrf(env, session);

    if (request.method === "POST") {
      const form = new URLSearchParams(await request.text());
      if (!safeEqual(form.get("csrf") || "", csrf)) {
        return html(
          renderDashboard(state, csrf, url, "نشست منقضی شده است؛ صفحه را دوباره باز کنید."),
          403,
        );
      }

      // Work on a copy so a failed KV write never corrupts the in-memory cache.
      state = cloneState(state);

      if (url.pathname === "/inbounds") {
        return createInbound(env, state, form, csrf, url);
      }
      let m = url.pathname.match(/^\/inbounds\/([a-z0-9]+)\/delete$/);
      if (m) {
        const removed = state.inbounds.find((item) => item.id === m[1]);
        state.inbounds = state.inbounds.filter((item) => item.id !== m[1]);
        await saveState(env, state);
        await removeClientsUsage(env, removed ? removed.clients : []);
        return redirect("/?msg=deleted");
      }
      m = url.pathname.match(/^\/inbounds\/([a-z0-9]+)\/update$/);
      if (m) {
        return updateInbound(env, state, m[1], form, csrf, url);
      }
      m = url.pathname.match(/^\/inbounds\/([a-z0-9]+)\/clients$/);
      if (m) {
        return createClient(env, state, m[1], form, csrf, url);
      }
      m = url.pathname.match(/^\/clients\/([a-z0-9]+)\/delete$/);
      if (m) {
        const removed = [];
        for (const inbound of state.inbounds) {
          removed.push(...inbound.clients.filter((c) => c.id === m[1]));
          inbound.clients = inbound.clients.filter((c) => c.id !== m[1]);
        }
        await saveState(env, state);
        await removeClientsUsage(env, removed);
        return redirect("/?msg=deleted");
      }
      if (url.pathname === "/ips/import") {
        return importCleanIps(env, state, form, csrf, url);
      }
      if (url.pathname === "/ips/reset") {
        state.cleanIps = [];
        await saveState(env, state);
        return redirect("/?msg=ipsreset");
      }
      m = url.pathname.match(/^\/clients\/([a-z0-9]+)\/(limits|extend|toggle|reset-usage)$/);
      if (m) {
        if (m[2] === "limits") return updateClientLimits(env, state, m[1], form, csrf, url);
        if (m[2] === "extend") return extendClient(env, state, m[1], form, csrf, url);
        if (m[2] === "toggle") return toggleClient(env, state, m[1]);
        return resetClientUsage(env, state, m[1]);
      }
      return json({ ok: false, error: "not found" }, 404);
    }

    if (url.pathname === "/") {
      return html(renderDashboard(state, csrf, url));
    }

    return html(renderNotFound(), 404);
    } catch (error) {
      return unavailableResponse(request, url, error);
    }
  },
};

/* ------------------------------------------------------------------ state */

function normalizeClient(client) {
  if (!client || typeof client !== "object") return client;
  const out = { ...client };
  out.enabled = client.enabled !== false;
  let expiresAt = null;
  if (typeof client.expiresAt === "string" && client.expiresAt) {
    const parsed = Date.parse(client.expiresAt);
    if (Number.isFinite(parsed)) expiresAt = new Date(parsed).toISOString();
  }
  out.expiresAt = expiresAt;
  const limit = Number(client.trafficLimitBytes);
  out.trafficLimitBytes = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : null;
  const used = Number(client.usedBytes);
  out.usedBytes = Number.isFinite(used) && used > 0 ? Math.floor(used) : 0;
  return out;
}

function clientState(client, now = Date.now()) {
  const expiresMs = client.expiresAt ? Date.parse(client.expiresAt) : null;
  const hasExpiry = expiresMs !== null && Number.isFinite(expiresMs);
  const expired = hasExpiry && expiresMs <= now;
  const limitValue = client.trafficLimitBytes;
  const limit = Number(limitValue);
  const hasLimit =
    limitValue !== null && limitValue !== undefined && Number.isFinite(limit) && limit > 0;
  const used = Math.max(0, Number(client.usedBytes) || 0);
  const quotaExceeded = hasLimit && used >= limit;
  const disabled = client.enabled === false;
  const active = !disabled && !expired && !quotaExceeded;
  const reason = disabled ? "disabled" : expired ? "expired" : quotaExceeded ? "quota" : "";
  const daysLeft = hasExpiry ? Math.max(0, Math.ceil((expiresMs - now) / DAY_MS)) : null;
  return {
    active,
    reason,
    expired,
    quotaExceeded,
    disabled,
    daysLeft,
    expiresMs,
    hasExpiry,
    hasLimit,
    limit,
    used,
  };
}

function normalizeDigits(value) {
  return String(value ?? "")
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/٫/g, ".")
    .trim();
}

/* Parses `days` (days from now) and/or `expires` (YYYY-MM-DD, end of day UTC). */
function parseExpiryForm(form, baseNow = Date.now()) {
  const daysRaw = normalizeDigits(form.get("days"));
  const dateRaw = normalizeDigits(form.get("expires"));
  if (daysRaw && daysRaw !== "0") {
    if (!/^\d{1,4}$/.test(daysRaw)) {
      return { error: "مدت اعتبار باید عدد صحیح بین ۱ تا ۳۶۵۰ روز باشد." };
    }
    const days = Number(daysRaw);
    if (days < 1 || days > 3650) {
      return { error: "مدت اعتبار باید بین ۱ تا ۳۶۵۰ روز باشد." };
    }
    return { expiresAt: new Date(baseNow + days * DAY_MS).toISOString() };
  }
  if (dateRaw) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateRaw)) {
      return { error: "تاریخ انقضا باید به شکل YYYY-MM-DD باشد." };
    }
    const parsed = Date.parse(`${dateRaw}T23:59:59.999Z`);
    if (!Number.isFinite(parsed)) {
      return { error: "تاریخ انقضای واردشده معتبر نیست." };
    }
    return { expiresAt: new Date(parsed).toISOString() };
  }
  return { expiresAt: null };
}

/* Parses `limitGB` (gigabytes, decimals allowed; empty or 0 = unlimited). */
function parseQuotaForm(form) {
  const raw = normalizeDigits(form.get("limitGB"));
  if (!raw) return { trafficLimitBytes: null };
  if (!/^\d+(\.\d{1,3})?$/.test(raw)) {
    return { error: "حجم مجاز باید عدد مثبت بر حسب گیگابایت باشد (مثلاً 30 یا 0.5)." };
  }
  const gb = Number(raw);
  if (!Number.isFinite(gb) || gb <= 0) return { trafficLimitBytes: null };
  if (gb > 102400) {
    return { error: "حجم مجاز حداکثر ۱۰۲۴۰۰ گیگابایت (۱۰۰ ترابایت) است." };
  }
  return { trafficLimitBytes: Math.max(1, Math.round(gb * GB_BYTES)) };
}

function formatBytes(bytes) {
  const n = Math.max(0, Number(bytes) || 0);
  if (n < 1024) return `${Math.round(n)} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / GB_BYTES).toFixed(2)} GB`;
}

function formatDate(iso) {
  if (!iso) return "-";
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "-";
  return d.toISOString().slice(0, 10);
}

function blockedMessage(status) {
  if (status && status.reason === "disabled") return "این اشتراک توسط مدیر غیرفعال شده است.";
  if (status && status.reason === "expired") return "زمان اعتبار این اشتراک به پایان رسیده است.";
  if (status && status.reason === "quota") return "حجم مجاز این اشتراک تمام شده است.";
  return "این اشتراک در حال حاضر فعال نیست.";
}

function clientBadges(client, now = Date.now()) {
  const st = clientState(client, now);
  const badges = [];
  if (st.disabled) badges.push(`<span class="badge danger">غیرفعال</span>`);
  else if (st.expired) badges.push(`<span class="badge danger">منقضی</span>`);
  else if (st.quotaExceeded) badges.push(`<span class="badge danger">اتمام حجم</span>`);
  else badges.push(`<span class="badge">فعال</span>`);
  if (st.hasExpiry && !st.expired) {
    badges.push(`<span class="badge cyan"><span dir="ltr">${st.daysLeft}</span> روز مانده</span>`);
  }
  if (st.hasLimit) {
    badges.push(`<span class="badge cyan" dir="ltr">${formatBytes(st.used)} / ${formatBytes(st.limit)}</span>`);
  }
  return badges.join(" ");
}

function usageLine(client, now = Date.now()) {
  const st = clientState(client, now);
  const expiry = st.hasExpiry
    ? `اعتبار تا <b dir="ltr">${formatDate(client.expiresAt)}</b>${st.expired ? "" : ` · <b>${st.daysLeft}</b> روز مانده`}`
    : "بدون تاریخ انقضا";
  const usage = st.hasLimit
    ? `مصرف <b dir="ltr">${formatBytes(st.used)}</b> از <b dir="ltr">${formatBytes(st.limit)}</b>`
    : `مصرف <b dir="ltr">${formatBytes(st.used)}</b> · حجم نامحدود`;
  return `${expiry} · ${usage}`;
}

function usageMeter(client) {
  const st = clientState(client);
  if (!st.hasLimit) return "";
  const pct = Math.max(0, Math.min(100, Math.round((st.used / st.limit) * 100)));
  return `<div class="meter${st.quotaExceeded || pct >= 90 ? " hot" : ""}" title="${pct}%"><i style="width:${pct}%"></i></div>`;
}

const STATE_CACHE_MS = 15000;
// Usage counters are committed to KV at most once per this interval per client
// (and on disconnect when due), keeping the free plan's 1,000 writes/day safe.
const USAGE_FLUSH_MS = 180000;

let stateCache = null; // { state, at }
const usageCache = new Map(); // clientId -> latest usage bytes (in-memory)
const usageWritten = new Map(); // clientId -> value last persisted to KV
const usageLastWrite = new Map(); // clientId -> epoch ms of last write attempt
let usageFlushChain = Promise.resolve();

function cloneState(state) {
  return JSON.parse(JSON.stringify(state));
}

function kvError(error) {
  const wrapped = new Error(String((error && error.message) || error || "KV error"));
  wrapped.cause = error;
  wrapped.kv = true;
  return wrapped;
}

async function loadState(env) {
  if (!env.PANEL) throw kvError(new Error("PANEL KV binding is missing"));
  const now = Date.now();
  if (stateCache && now - stateCache.at < STATE_CACHE_MS) {
    return stateCache.state;
  }

  let raw;
  try {
    raw = await env.PANEL.get("state");
  } catch (error) {
    throw kvError(error);
  }

  let state = { inbounds: [], cleanIps: [] };
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      const inbounds = Array.isArray(parsed.inbounds)
        ? parsed.inbounds.map((inbound) => ({
            ...inbound,
            clients: Array.isArray(inbound.clients)
              ? inbound.clients.map(normalizeClient)
              : [],
          }))
        : [];
      state = {
        inbounds,
        cleanIps: Array.isArray(parsed.cleanIps)
          ? parsed.cleanIps
              .filter((item) => item && isIpLiteral(item.address))
              .slice(0, MAX_CLEAN_IPS)
              .map((item) => ({
                address: String(item.address),
                port:
                  Number.isInteger(item.port) && item.port >= 1 && item.port <= 65535
                    ? item.port
                    : PUBLIC_PORT,
                label: String(item.label || "").slice(0, 40),
              }))
          : [],
      };
    } catch {
      state = { inbounds: [], cleanIps: [] };
    }
  }

  // Usage counters live in their own KV keys so relayed traffic never
  // overwrites concurrent dashboard edits in `state`. Each key is read at most
  // once per isolate; after that the in-memory map is authoritative here and
  // is flushed back to KV in batches.
  const clients = [];
  for (const inbound of state.inbounds) {
    for (const client of inbound.clients) clients.push(client);
  }
  const missing = clients.filter((client) => !usageCache.has(client.id));
  if (missing.length) {
    try {
      const values = await Promise.all(
        missing.map((client) =>
          env.PANEL.get(`usage:${client.id}`).catch(() => null),
        ),
      );
      missing.forEach((client, index) => {
        const rawValue = values[index];
        const value = Number(rawValue);
        if (
          rawValue !== null &&
          rawValue !== undefined &&
          Number.isFinite(value) &&
          value >= 0
        ) {
          const total = Math.floor(value);
          usageCache.set(client.id, total);
          usageWritten.set(client.id, total);
          usageLastWrite.set(client.id, Date.now());
        }
      });
    } catch {}
  }
  for (const client of clients) {
    if (usageCache.has(client.id)) client.usedBytes = usageCache.get(client.id);
  }

  stateCache = { state, at: Date.now() };
  return state;
}

async function saveState(env, state) {
  try {
    await env.PANEL.put("state", JSON.stringify(state));
  } catch (error) {
    throw kvError(error);
  }
  stateCache = { state, at: Date.now() };
}

function countClients(state) {
  return state.inbounds.reduce((sum, item) => sum + item.clients.length, 0);
}

function countActiveClients(state) {
  const now = Date.now();
  let total = 0;
  for (const inbound of state.inbounds) {
    for (const client of inbound.clients) {
      if (clientState(client, now).active) total += 1;
    }
  }
  return total;
}

function findClient(state, token) {
  for (const inbound of state.inbounds) {
    const client = inbound.clients.find((c) => c.token === token);
    if (client) return { inbound, client };
  }
  return null;
}

function findClientById(state, id) {
  for (const inbound of state.inbounds) {
    const client = inbound.clients.find((c) => c.id === id);
    if (client) return { inbound, client };
  }
  return null;
}

function addClientUsage(env, clientId, delta) {
  if (!clientId) return 0;
  const amount = Math.floor(Number(delta) || 0);
  if (!(amount > 0)) return usageCache.get(clientId) || 0;
  const next = (usageCache.get(clientId) || 0) + amount;
  usageCache.set(clientId, next);
  if (stateCache && stateCache.state) {
    for (const inbound of stateCache.state.inbounds || []) {
      const found = (inbound.clients || []).find((client) => client.id === clientId);
      if (found) {
        found.usedBytes = next;
        break;
      }
    }
  }
  return next;
}

function flushUsage(env, force = false) {
  if (!env || !env.PANEL) return Promise.resolve();
  usageFlushChain = usageFlushChain
    .then(async () => {
      const now = Date.now();
      const jobs = [];
      for (const [clientId, total] of usageCache) {
        if (usageWritten.get(clientId) === total) continue;
        const last = usageLastWrite.get(clientId) || 0;
        if (!force && now - last < USAGE_FLUSH_MS) continue;
        usageLastWrite.set(clientId, now);
        jobs.push(
          env.PANEL.put(`usage:${clientId}`, String(total))
            .then(() => {
              if (usageCache.get(clientId) === total) usageWritten.set(clientId, total);
            })
            .catch(() => {}),
        );
      }
      if (jobs.length) await Promise.all(jobs);
    })
    .catch(() => {});
  return usageFlushChain;
}

async function removeClientsUsage(env, clients) {
  for (const client of clients || []) {
    const id = client && client.id;
    if (!id) continue;
    usageCache.delete(id);
    usageWritten.delete(id);
    usageLastWrite.delete(id);
    try {
      await env.PANEL.delete(`usage:${id}`);
    } catch {}
  }
}

function unavailableResponse(request, url, error) {
  const text = String((error && error.message) || error || "");
  const bindingMissing = /binding is missing/i.test(text);
  // Any other failure coming from a KV read/write is almost always the free
  // plan's daily quota (429/10048), so treat it as the quota message.
  const limit =
    (Boolean(error && error.kv) && !bindingMissing) ||
    /429|usage limit|rate limit|quota|10048/i.test(text);
  const code = limit ? "KV_LIMIT" : "SERVICE_ERROR";
  const message = limit
    ? "سهمیهٔ روزانهٔ Cloudflare KV برای امروز پر شده است. این محدودیت هر روز ساعت ۰۰:۰۰ UTC (۰۳:۳۰ به وقت تهران) صفر می‌شود؛ یا با ارتقای پلن Workers به Paid این محدودیت برداشته می‌شود."
    : "خطای موقت در دسترسی به فضای ذخیره‌سازی پنل رخ داد. لطفاً چند لحظه بعد دوباره تلاش کنید.";
  const headers = { "cache-control": "no-store" };
  let retryAfter = 60;
  if (limit) {
    const now = new Date();
    const nextMidnight = Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate() + 1,
    );
    retryAfter = Math.max(60, Math.ceil((nextMidnight - now.getTime()) / 1000));
    headers["retry-after"] = String(retryAfter);
  }
  const isHealth = url.pathname === "/health" || url.pathname === "/healthz";
  const wantsJson =
    isHealth ||
    (url.pathname.endsWith("/ips") &&
      new URL(request.url).searchParams.get("format") === "json");
  if (wantsJson) {
    return new Response(
      JSON.stringify({ ok: false, error: code, message }, null, 2),
      {
        status: 503,
        headers: {
          ...headers,
          "content-type": "application/json; charset=utf-8",
          ...(isHealth ? { "access-control-allow-origin": "*" } : {}),
        },
      },
    );
  }
  const title =
    code === "KV_LIMIT"
      ? "سهمیهٔ روزانهٔ Cloudflare KV تمام شده است"
      : "پنل موقتاً در دسترس نیست";
  const body = `<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} — Xray Panel</title>
<style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b1020;color:#e5e7eb;font-family:system-ui,Tahoma,sans-serif;padding:24px}
.box{max-width:560px;border:1px solid #26304d;border-radius:16px;padding:24px;background:#111827;line-height:1.9}
h1{font-size:1.15rem;margin:0 0 12px;color:#fca5a5}
p{margin:0 0 10px;font-size:.95rem;color:#cbd5e1}
code{direction:ltr;display:inline-block;background:#0b1020;padding:2px 6px;border-radius:6px;color:#93c5fd}
small{color:#94a3b8}
</style>
</head>
<body>
<div class="box">
<h1>${title}</h1>
<p>${message}</p>
${limit ? `<p>زمان تقریبی باقی‌مانده تا ریست: <b>${Math.ceil(retryAfter / 60)} دقیقه</b> (ریست در ۰۰:۰۰ UTC / ۰۳:۳۰ تهران).</p>` : ""}
<p><small>کد خطا: <code>${code}</code> · این خطا از سهمیهٔ سرویس Cloudflare Workers KV می‌آید، نه از خود پنل.</small></p>
</div>
</body>
</html>`;
  return new Response(body, {
    status: 503,
    headers: { ...headers, "content-type": "text/html; charset=utf-8" },
  });
}

/* ------------------------------------------------------------------- auth */

function enc(text) {
  return new TextEncoder().encode(text);
}

function hex(buffer) {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function hmac(secret, message) {
  const key = await crypto.subtle.importKey(
    "raw",
    enc(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return hex(await crypto.subtle.sign("HMAC", key, enc(message)));
}

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function secret(env) {
  if (!env.PANEL_SECRET) throw new Error("PANEL_SECRET is not set");
  return env.PANEL_SECRET;
}

function cookieValue(request, name) {
  const raw = request.headers.get("cookie") || "";
  for (const part of raw.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return "";
}

async function readSession(request, env) {
  const value = cookieValue(request, "panel");
  if (!value) return "";
  const [exp, sig] = value.split(".");
  if (!exp || !sig) return "";
  if (Number(exp) < Date.now()) return "";
  const expected = await hmac(secret(env), `session:${exp}`);
  return safeEqual(sig, expected) ? value : "";
}

function setCookie(value) {
  const maxAge = Math.floor(SESSION_TTL / 1000);
  return `panel=${value}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAge}`;
}

function clearCookie() {
  return "panel=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0";
}

async function makeCsrf(env, session) {
  return hmac(secret(env), `csrf:${session}`);
}

async function login(request, env) {
  const form = new URLSearchParams(await request.text());
  const password = form.get("password") || "";
  const expected = env.PANEL_PASSWORD || "";
  const ok =
    expected.length > 0 &&
    safeEqual(await hmac("compare", password), await hmac("compare", expected));
  if (!ok) {
    return html(renderLogin("رمز عبور درست نیست."), 401);
  }
  const exp = Date.now() + SESSION_TTL;
  const sig = await hmac(secret(env), `session:${exp}`);
  return redirect("/", { "set-cookie": setCookie(`${exp}.${sig}`) });
}

/* -------------------------------------------------------------- mutations */

function isIpLiteral(value) {
  const v = String(value || "").trim();
  if (!v || /\s/.test(v)) return false;
  if (/^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/.test(v)) {
    return true;
  }
  if (!v.includes(":")) return false;
  try {
    new URL(`http://[${v}]/`);
    return true;
  } catch {
    return false;
  }
}

function parseCleanIps(text) {
  const entries = [];
  const seen = new Set();
  let skipped = 0;
  const lines = String(text || "").split(/\r?\n/);
  outer: for (const rawLine of lines) {
    let line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    let label = "";
    const bar = line.indexOf("|");
    if (bar >= 0) {
      label = line.slice(bar + 1).trim().slice(0, 40);
      line = line.slice(0, bar).trim();
    }
    const hash = line.indexOf("#");
    if (hash >= 0) line = line.slice(0, hash).trim();
    for (const token of line.split(/[\s,]+/).filter(Boolean)) {
      let address = token;
      let port = PUBLIC_PORT;
      if (token.startsWith("[")) {
        const m = token.match(/^\[([^\]]+)\](?::(\d+))?$/);
        if (!m) {
          skipped += 1;
          continue;
        }
        address = m[1];
        port = m[2] ? Number(m[2]) : PUBLIC_PORT;
      } else if (token.split(":").length === 2) {
        const [hostPart, portPart] = token.split(":");
        address = hostPart;
        port = Number(portPart);
      }
      if (
        !isIpLiteral(address) ||
        !Number.isInteger(port) ||
        port < 1 ||
        port > 65535
      ) {
        skipped += 1;
        continue;
      }
      const key = `${address.toLowerCase()}:${port}`;
      if (seen.has(key)) continue;
      seen.add(key);
      entries.push({ address, port, label });
      if (entries.length >= MAX_CLEAN_IPS) break outer;
    }
  }
  return { entries, skipped };
}

async function importCleanIps(env, state, form, csrf, url) {
  const { entries, skipped } = parseCleanIps(form.get("ips") || "");
  if (!entries.length) {
    return html(
      renderDashboard(
        state,
        csrf,
        url,
        "هیچ آی‌پی معتبری پیدا نشد. هر خط باید به شکل ip:port یا ip باشد (IPv4 یا IPv6).",
      ),
      400,
    );
  }
  state.cleanIps = entries;
  await saveState(env, state);
  return redirect(`/?msg=ips${skipped ? `&skip=${skipped}` : ""}`);
}

function activeIps(state) {
  const custom = state && Array.isArray(state.cleanIps) ? state.cleanIps : [];
  if (custom.length) {
    return custom.map((item) => ({
      address: item.address,
      port: item.port || PUBLIC_PORT,
      label: item.label || "IP Scanner",
    }));
  }
  return DEFAULT_IPS.map(([address, label]) => ({
    address,
    port: PUBLIC_PORT,
    label,
  }));
}

function validateInbound(form) {
  const remark = (form.get("remark") || "").trim().slice(0, 60) || "inbound";
  const protocol = (form.get("protocol") || "vless").trim();
  const remote = (form.get("remote") || "").trim();
  let path = (form.get("path") || "/ws").trim();
  if (!path.startsWith("/")) path = `/${path}`;
  path = path.replace(/\s+/g, "").slice(0, 80);

  if (!["vless", "vmess", "trojan"].includes(protocol)) return { error: "پروتکل نامعتبر است." };
  if (path === "/") return { error: "مسیر نمی‌تواند / باشد؛ مثلاً /ws." };
  if (!/^[A-Za-z0-9_\-/]+$/.test(path)) return { error: "مسیر فقط حروف/عدد/-/_/. باشد." };
  if (remote) {
    if (!/^[^\s:]+:\d{1,5}$/.test(remote)) {
      return { error: "مقصد را به شکل host:port وارد کنید یا خالی بگذارید." };
    }
    const port = Number(remote.split(":").pop());
    if (!(port >= 1 && port <= 65535)) return { error: "پورت مقصد نامعتبر است." };
  } else if (protocol !== "vless") {
    return { error: "بدون مقصد فقط VLESS (حالت لبه) پشتیبانی می‌شود." };
  }
  return { value: { remark, protocol, remote, path } };
}

async function createInbound(env, state, form, csrf, url) {
  const result = validateInbound(form);
  if (result.error) return html(renderDashboard(state, csrf, url, result.error), 400);

  const pathTaken = state.inbounds.some((item) => item.path === result.value.path);
  if (pathTaken) {
    return html(
      renderDashboard(state, csrf, url, "این مسیر قبلاً استفاده شده است."),
      400,
    );
  }
  state.inbounds.push({
    id: randomId(),
    ...result.value,
    clients: [],
  });
  await saveState(env, state);
  return redirect("/?msg=inbound");
}

async function updateInbound(env, state, id, form, csrf, url) {
  const inbound = state.inbounds.find((item) => item.id === id);
  if (!inbound) return redirect("/?msg=missing");
  const result = validateInbound(form);
  if (result.error) return html(renderDashboard(state, csrf, url, result.error), 400);

  const clash = state.inbounds.some(
    (item) => item.id !== id && item.path === result.value.path,
  );
  if (clash) {
    return html(
      renderDashboard(state, csrf, url, "این مسیر قبلاً استفاده شده است."),
      400,
    );
  }
  Object.assign(inbound, result.value);
  await saveState(env, state);
  return redirect("/?msg=updated");
}

async function createClient(env, state, inboundId, form, csrf, url) {
  const inbound = state.inbounds.find((item) => item.id === inboundId);
  if (!inbound) return redirect("/?msg=missing");

  const email = (form.get("email") || "").trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{1,31}$/.test(email)) {
    return html(
      renderDashboard(state, csrf, url, "ایمیل: ۲ تا ۳۲ کاراکتر a-z/0-9/._-"),
      400,
    );
  }
  const duplicate = state.inbounds.some((item) =>
    item.clients.some((client) => client.email === email),
  );
  if (duplicate) {
    return html(
      renderDashboard(state, csrf, url, "این ایمیل قبلاً استفاده شده است."),
      400,
    );
  }

  const expiry = parseExpiryForm(form);
  if (expiry.error) {
    return html(renderDashboard(state, csrf, url, expiry.error), 400);
  }
  const quota = parseQuotaForm(form);
  if (quota.error) {
    return html(renderDashboard(state, csrf, url, quota.error), 400);
  }

  const id = randomId();
  inbound.clients.push({
    id,
    email,
    uuid: crypto.randomUUID(),
    token: randomToken(),
    created: new Date().toISOString(),
    enabled: true,
    expiresAt: expiry.expiresAt,
    trafficLimitBytes: quota.trafficLimitBytes,
    usedBytes: 0,
  });
  await saveState(env, state);
  usageCache.set(id, 0);
  usageWritten.set(id, 0);
  usageLastWrite.set(id, Date.now());
  return redirect("/?msg=client");
}

async function updateClientLimits(env, state, id, form, csrf, url) {
  const found = findClientById(state, id);
  if (!found) return redirect("/?msg=missing");
  const expiry = parseExpiryForm(form);
  if (expiry.error) {
    return html(renderDashboard(state, csrf, url, expiry.error), 400);
  }
  const quota = parseQuotaForm(form);
  if (quota.error) {
    return html(renderDashboard(state, csrf, url, quota.error), 400);
  }
  const { client } = found;
  client.expiresAt = expiry.expiresAt;
  client.trafficLimitBytes = quota.trafficLimitBytes;
  client.enabled = client.enabled !== false;
  await saveState(env, state);
  return redirect("/?msg=limits");
}

async function extendClient(env, state, id, form, csrf, url) {
  const found = findClientById(state, id);
  if (!found) return redirect("/?msg=missing");
  const days = Number(normalizeDigits(form.get("days")));
  if (!Number.isInteger(days) || days < 1 || days > 3650) {
    return html(
      renderDashboard(state, csrf, url, "مدت تمدید باید عدد صحیح بین ۱ تا ۳۶۵۰ روز باشد."),
      400,
    );
  }
  const { client } = found;
  const now = Date.now();
  const current = client.expiresAt ? Date.parse(client.expiresAt) : NaN;
  // Extend from the current expiry if it is still in the future, otherwise from now.
  const base = Number.isFinite(current) && current > now ? current : now;
  client.expiresAt = new Date(base + days * DAY_MS).toISOString();
  await saveState(env, state);
  return redirect("/?msg=extend");
}

async function toggleClient(env, state, id) {
  const found = findClientById(state, id);
  if (!found) return redirect("/?msg=missing");
  found.client.enabled = found.client.enabled === false;
  await saveState(env, state);
  return redirect("/?msg=toggle");
}

async function resetClientUsage(env, state, id) {
  const found = findClientById(state, id);
  if (!found) return redirect("/?msg=missing");
  found.client.usedBytes = 0;
  usageCache.set(id, 0);
  usageWritten.delete(id);
  try {
    await env.PANEL.put(`usage:${id}`, "0");
    usageWritten.set(id, 0);
    usageLastWrite.set(id, Date.now());
  } catch {
    usageLastWrite.set(id, 0);
  }
  await saveState(env, state);
  return redirect("/?msg=usage");
}

/* ------------------------------------------------------------- share links */

function publicHost(request) {
  const forwarded = (request.headers.get("x-public-host") || "").trim().toLowerCase();
  if (/^[a-z0-9.-]{3,253}$/.test(forwarded)) return forwarded;
  return new URL(request.url).hostname;
}

function buildLink(inbound, client, host, address = host, port = PUBLIC_PORT) {
  const path = encodeURIComponent(inbound.path);
  const label = encodeURIComponent(`${inbound.remark}-${client.email}`);
  const sni = encodeURIComponent(host);

  if (inbound.protocol === "vmess") {
    const payload = {
      v: "2",
      ps: `${inbound.remark}-${client.email}`,
      add: address,
      port: String(port),
      id: client.uuid,
      aid: "0",
      scy: "auto",
      net: "ws",
      type: "none",
      host,
      path: inbound.path,
      tls: "tls",
      sni: host,
    };
    return `vmess://${b64(JSON.stringify(payload))}`;
  }

  const scheme = inbound.protocol; // vless | trojan
  const endpoint = String(address).includes(":") ? `[${address}]:${port}` : `${address}:${port}`;
  return (
    `${scheme}://${client.uuid}@${endpoint}` +
    `?encryption=none&type=ws&path=${path}&security=tls&sni=${sni}&host=${sni}&fp=chrome` +
    `#${label}`
  );
}

function linksFor(inbound, client, host, state) {
  const main = buildLink(inbound, client, host);
  const ips = activeIps(state).map((item) => ({
    address: item.address,
    port: item.port,
    label: item.label,
    link: buildLink(inbound, client, host, item.address, item.port),
  }));
  return { main, ips };
}

async function subscription(state, request, token, view) {
  const found = findClient(state, token);
  if (!found) return html(renderNotFound(), 404);
  const host = publicHost(request);
  const { inbound, client } = found;
  const status = clientState(client);

  if (!status.active) {
    if (view === "ips") {
      if (new URL(request.url).searchParams.get("format") === "json") {
        return json(
          {
            ok: false,
            reason: status.reason,
            error: blockedMessage(status),
            email: client.email,
          },
          403,
        );
      }
      return new Response(`blocked: ${status.reason}\n`, {
        status: 403,
        headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
      });
    }
    return html(renderBlocked(client, status), 403);
  }

  const { main, ips } = linksFor(inbound, client, host, state);

  if (view === "ips") {
    if (new URL(request.url).searchParams.get("format") === "json") {
      return json({
        host,
        port: PUBLIC_PORT,
        count: ips.length,
        source: state.cleanIps && state.cleanIps.length ? "custom" : "default",
        ips: ips.map((item) => ({
          address: item.address,
          port: item.port,
          label: item.label,
          link: item.link,
        })),
      });
    }
    const body = ips.map((item) => `${item.address}:${item.port}`).join("\n") + "\n";
    return new Response(body, {
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "cache-control": "no-store",
      },
    });
  }

  if (view) {
    return html(renderSubView(inbound, client, main, ips, host));
  }

  const body = b64([main, ...ips.map((item) => item.link)].join("\n"));
  return new Response(body, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      "profile-title": `base64:${b64(`${inbound.remark}-${client.email}`)}`,
    },
  });
}

/* -------------------------------------------------------------------- relay */

async function relay(request, env, url, ctx) {
  const state = await loadState(env);
  if (ctx && typeof ctx.waitUntil === "function") {
    try {
      ctx.waitUntil(flushUsage(env));
    } catch {}
  }
  const inbound = state.inbounds
    .filter((item) => matchesPath(url.pathname, item.path))
    .sort((a, b) => b.path.length - a.path.length)[0];

  if (!inbound) {
    return new Response("unknown websocket path", { status: 404 });
  }

  if (!inbound.remote) {
    return edgeVless(request, inbound, env, state, ctx);
  }

  const [hostname, port] = splitRemote(inbound.remote);
  const upstream = new URL(url.toString());
  upstream.protocol = [443, 8443, 2053, 2083, 2087, 2096, 80].includes(Number(port))
    ? "https:"
    : "http:";
  if (Number(port) === 80) upstream.protocol = "http:";
  upstream.hostname = hostname;
  upstream.port = String(port);

  const headers = new Headers(request.headers);
  headers.set("Upgrade", "websocket");
  headers.set("Connection", "Upgrade");
  try {
    headers.set("Host", hostname);
  } catch {}

  let response;
  try {
    response = await fetch(
      new Request(upstream.toString(), { headers, redirect: "manual" }),
    );
  } catch (error) {
    return new Response(`upstream connection failed: ${error.message}`, { status: 502 });
  }

  const remote = response.webSocket;
  if (!remote) return new Response("upstream refused websocket", { status: 502 });

  const pair = createWebSocketPair();
  const client = pair[0];
  const server = pair[1];
  server.accept();
  remote.accept();
  pipe(server, remote);
  pipe(remote, server);
  return new Response(null, { status: 101, webSocket: client });
}

function createWebSocketPair() {
  const Pair = WebSocketPair;
  return new Pair();
}

/* edge mode: the Worker itself speaks VLESS, no origin server needed */

function edgeVless(request, inbound, env, state, ctx) {
  if (inbound.protocol !== "vless") {
    return new Response("edge mode supports vless only", { status: 400 });
  }
  const pair = createWebSocketPair();
  const client = pair[0];
  const server = pair[1];
  server.accept();
  serveVless(server, inbound, env, state, ctx);
  return new Response(null, { status: 101, webSocket: client });
}

const USAGE_COMMIT_MS = 15000;

function serveVless(ws, inbound, env, state, ctx) {
  const allowed = new Map(
    inbound.clients.map((client) => [String(client.uuid || "").toLowerCase(), client]),
  );

  let buffer = new Uint8Array(0);
  let socket = null;
  let writer = null;
  let chain = Promise.resolve();
  let closed = false;

  // Per-client usage accounting. Counters are committed to `usage:<id>` in KV
  // (debounced) so they never overwrite the shared `state` document.
  let client = null;
  let accounted = 0;
  let flushed = 0;
  let flushTimer = null;
  let usageChain = Promise.resolve();
  let finished = false;

  const commitUsage = () => {
    if (!client) return usageChain;
    const delta = accounted - flushed;
    if (delta <= 0) return usageChain;
    flushed = accounted;
    usageChain = usageChain
      .then(() => addClientUsage(env, client.id, delta))
      .catch(() => {});
    return usageChain;
  };

  const keepAlive = (promise) => {
    try {
      if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(promise);
    } catch {}
  };

  const finish = () => {
    if (finished) return;
    finished = true;
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    closed = true;
    keepAlive(commitUsage().then(() => flushUsage(env)));
  };

  const stopForLimit = (reason) => {
    if (closed) return;
    finish();
    try { ws.close(1008, reason); } catch {}
    try { if (socket) socket.close(); } catch {}
  };

  const countBytes = (bytes) => {
    if (!client || !(bytes > 0) || closed) return;
    const status = clientState(client);
    const projected = (Number(client.usedBytes) || 0) + accounted + bytes;
    if (status.hasLimit && projected > status.limit) {
      accounted += bytes;
      stopForLimit("quota exceeded");
      return;
    }
    accounted += bytes;
    if (!flushTimer) {
      flushTimer = setTimeout(() => {
        flushTimer = null;
        if (!client || closed) return;
        // Re-check expiry / disable / quota on long-lived connections.
        const live = clientState(client);
        if (live.hasLimit && (Number(client.usedBytes) || 0) + accounted >= live.limit) {
          stopForLimit("quota exceeded");
          return;
        }
        if (live.disabled || live.expired) stopForLimit(`subscription ${live.reason}`);
        keepAlive(commitUsage().then(() => flushUsage(env)));
      }, USAGE_COMMIT_MS);
    }
  };

  ws.addEventListener("close", () => {
    finish();
    try { if (socket) socket.close(); } catch {}
  });

  const fail = () => {
    finish();
    try { ws.close(1008, "bad vless request"); } catch {}
  };

  const queue = (bytes) => {
    chain = chain.then(() => writer.write(bytes)).catch(() => {});
    return chain;
  };

  const open = (hostname, port, initial) => {
    let connection;
    try {
      connection = connect({ hostname, port });
    } catch {
      return fail();
    }
    socket = connection;
    writer = connection.writable.getWriter();
    if (initial.length) queue(initial);
    pump();

    connection.closed
      .catch(() => {})
      .finally(() => {
        finish();
        try { ws.close(1000, "done"); } catch {}
      });

    async function pump() {
      const reader = connection.readable.getReader();
      let headerSent = false;
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          if (!value || value.byteLength === 0) continue;
          countBytes(value.byteLength);
          if (closed) break;
          const payload = headerSent
            ? value
            : joinBytes(new Uint8Array([0, 0]), new Uint8Array(value));
          headerSent = true;
          ws.send(payload);
        }
      } catch {}
      finish();
      try { ws.close(1000, "done"); } catch {}
    }
  };

  ws.addEventListener("message", (event) => {
    if (closed) return;
    const chunk = new Uint8Array(event.data);

    if (socket) {
      countBytes(chunk.byteLength);
      if (closed) return;
      queue(chunk);
      return;
    }

    buffer = joinBytes(buffer, chunk);
    if (buffer.byteLength < 19) return;
    if (buffer[0] !== 0) return fail();

    const uuid = uuidFrom(buffer.subarray(1, 17));
    const candidate = allowed.get(uuid);
    if (!candidate) return fail();
    if (!clientState(candidate).active) return fail();
    client = { ...candidate };

    const optionLength = buffer[17];
    const base = 18 + optionLength;
    if (buffer.byteLength < base + 4) return;

    const command = buffer[base];
    const port = (buffer[base + 1] << 8) | buffer[base + 2];
    const addressType = buffer[base + 3];
    let offset = base + 4;
    let hostname = "";

    if (addressType === 1) {
      if (buffer.byteLength < offset + 4) return;
      hostname = [0, 1, 2, 3].map((i) => buffer[offset + i]).join(".");
      offset += 4;
    } else if (addressType === 2) {
      if (buffer.byteLength < offset + 1) return;
      const length = buffer[offset];
      if (buffer.byteLength < offset + 1 + length) return;
      hostname = new TextDecoder().decode(buffer.subarray(offset + 1, offset + 1 + length));
      offset += 1 + length;
    } else if (addressType === 3) {
      if (buffer.byteLength < offset + 16) return;
      hostname = ipv6From(buffer, offset);
      offset += 16;
    } else {
      return fail();
    }

    if (command !== 1) return fail();
    if (!hostname || !port) return fail();

    const early = new Uint8Array(buffer.subarray(offset));
    buffer = new Uint8Array(0);
    open(hostname, port, early);
  });
}

function joinBytes(first, second) {
  if (first.byteLength === 0) return second;
  const out = new Uint8Array(first.byteLength + second.byteLength);
  out.set(first, 0);
  out.set(second, first.byteLength);
  return out;
}

function uuidFrom(bytes) {
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function ipv6From(bytes, offset) {
  const groups = [];
  for (let index = 0; index < 16; index += 2) {
    groups.push(((bytes[offset + index] << 8) | bytes[offset + index + 1]).toString(16));
  }
  return groups.join(":");
}

function pipe(from, to) {
  from.addEventListener("message", (event) => {
    try {
      to.send(event.data);
    } catch {}
  });
  from.addEventListener("close", (event) => {
    try {
      to.close(event.code === 1005 || event.code === 1006 ? 1000 : event.code, event.reason || "");
    } catch {}
  });
  from.addEventListener("error", () => {
    try {
      to.close(1011, "upstream error");
    } catch {}
  });
}

function matchesPath(path, prefix) {
  if (path === prefix) return true;
  return path.startsWith(prefix.endsWith("/") ? prefix : `${prefix}/`);
}

function splitRemote(remote) {
  const index = remote.lastIndexOf(":");
  return [remote.slice(0, index), remote.slice(index + 1)];
}

/* ------------------------------------------------------------------ helpers */

function json(data, status = 200) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function withCors(response) {
  const headers = new Headers(response.headers);
  headers.set("access-control-allow-origin", "*");
  return new Response(response.body, { status: response.status, headers });
}

function png(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new Response(bytes, {
    headers: {
      "content-type": "image/png",
      "cache-control": "public, max-age=604800, immutable",
    },
  });
}

function html(body, status = 200) {
  return new Response(body, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "referrer-policy": "same-origin",
      "x-content-type-options": "nosniff",
    },
  });
}

function redirect(location, headers = {}) {
  return new Response(null, { status: 302, headers: { location, ...headers } });
}

function randomId() {
  return randomToken(10);
}

function randomToken(length = 24) {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, length * 2);
}

function b64(text) {
  const bytes = enc(text);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function esc(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/* ---------------------------------------------------------------------- UI */

const CSS = `
@font-face{font-family:Vazirmatn;src:url(https://cdn.jsdelivr.net/gh/rastikerdar/vazirmatn@v33.003/fonts/webfonts/Vazirmatn-Regular.woff2) format("woff2");font-weight:400;font-display:swap}
@font-face{font-family:Vazirmatn;src:url(https://cdn.jsdelivr.net/gh/rastikerdar/vazirmatn@v33.003/fonts/webfonts/Vazirmatn-Bold.woff2) format("woff2");font-weight:700;font-display:swap}
:root{--bg:#04070d;--panel:rgba(10,21,28,.78);--panel2:rgba(7,15,20,.92);
--line:rgba(94,234,212,.16);--line2:rgba(153,246,228,.42);--txt:#e8fbf7;--mut:#89a8a6;
--cyan:#22d3ee;--teal:#2dd4bf;--mint:#5eead4;--danger:#ff5470;
--acc:linear-gradient(135deg,#0f766e,#2dd4bf 55%,#67e8f9);
--r:18px;--ease:cubic-bezier(.2,.7,.2,1)}
*{box-sizing:border-box}
html{direction:rtl;scroll-behavior:smooth;overflow-x:hidden}
body{margin:0;min-height:100vh;font-family:Vazirmatn,"Segoe UI",Tahoma,system-ui,sans-serif;
color:var(--txt);line-height:1.85;background:var(--bg);overflow-x:hidden;
-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
/* ambient background ---------------------------------------------------- */
.aurora{position:fixed;inset:-10%;z-index:-3;pointer-events:none;overflow:hidden}
.aurora i{position:absolute;display:block;border-radius:50%;filter:blur(80px);opacity:.32;
animation:drift 22s var(--ease) infinite alternate}
.aurora i:nth-child(1){width:46vmax;height:46vmax;top:-12vmax;right:-6vmax;
background:radial-gradient(circle,#2dd4bf,transparent 68%)}
.aurora i:nth-child(2){width:38vmax;height:38vmax;bottom:-14vmax;left:-8vmax;
background:radial-gradient(circle,#22d3ee,transparent 68%);animation-duration:27s;animation-delay:-6s}
.aurora i:nth-child(3){width:30vmax;height:30vmax;top:32%;left:38%;
background:radial-gradient(circle,#6366f1,transparent 70%);opacity:.2;animation-duration:31s;animation-delay:-13s}
@keyframes drift{0%{transform:translate3d(0,0,0) scale(1)}50%{transform:translate3d(-4%,3%,0) scale(1.08)}100%{transform:translate3d(5%,-4%,0) scale(.96)}}
.mesh{position:fixed;inset:0;z-index:-2;pointer-events:none;
background-image:linear-gradient(rgba(94,234,212,.055) 1px,transparent 1px),
linear-gradient(90deg,rgba(94,234,212,.055) 1px,transparent 1px);
background-size:56px 56px;
-webkit-mask-image:radial-gradient(circle at 50% 18%,#000 0%,transparent 72%);
mask-image:radial-gradient(circle at 50% 18%,#000 0%,transparent 72%)}
.grain{position:fixed;inset:0;z-index:-1;pointer-events:none;opacity:.05;
background-image:url("data:image/svg+xml;charset=utf-8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='3'/%3E%3C/filter%3E%3Crect width='160' height='160' filter='url(%23n)' opacity='.55'/%3E%3C/svg%3E")}
/* layout -------------------------------------------------------------- */
.wrap{max-width:1100px;margin:0 auto;padding:24px 18px 46px;position:relative}
a{color:var(--cyan);text-decoration:none}
a:hover{color:#a5f3fc}
code{background:rgba(45,212,191,.09);border:1px solid var(--line);border-radius:7px;
padding:1px 6px;direction:ltr;display:inline-block;font-size:12px;
font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.top{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:20px}
.brand{display:flex;align-items:center;gap:11px;font-weight:800;font-size:14.5px;letter-spacing:1.4px}
.brand:hover{color:var(--txt)}
.mark{width:46px;height:46px;border-radius:14px;display:grid;place-items:center;position:relative;
background:radial-gradient(130% 130% at 30% 18%,rgba(45,212,191,.3),rgba(4,12,15,.92));
border:1px solid rgba(94,234,212,.35);flex:0 0 auto;overflow:hidden;
box-shadow:0 12px 30px rgba(45,212,191,.22),inset 0 1px 0 rgba(255,255,255,.09)}
.mark img,.mark svg{width:34px;height:34px;object-fit:contain;position:relative;z-index:1;
filter:drop-shadow(0 0 7px rgba(94,234,212,.55))}
.mark::after{content:"";position:absolute;inset:-45%;opacity:.3;
background:conic-gradient(from 0deg,transparent,rgba(255,255,255,.55),transparent 42%);
animation:spin 6.5s linear infinite;mix-blend-mode:overlay}
@keyframes spin{to{transform:rotate(1turn)}}
.brand small{display:block;font-weight:500;font-size:10.5px;color:var(--mut);letter-spacing:.2px}
.dot{display:inline-flex;align-items:center;gap:6px;font-size:11px;color:#9ef0c8}
.dot::before{content:"";width:7px;height:7px;border-radius:50%;background:#2dd4bf;box-shadow:0 0 0 0 rgba(45,212,191,.6);animation:pulse 2.4s infinite}
@keyframes pulse{70%{box-shadow:0 0 0 8px rgba(45,212,191,0)}100%{box-shadow:0 0 0 0 rgba(45,212,191,0)}}
h1,h2,h3{margin:0 0 10px;line-height:1.5}
h1{font-size:23px;letter-spacing:-.2px}
h2{font-size:17px}
h3{font-size:13.5px;color:#9df3e2}
.muted{color:var(--mut);font-size:13px}
.glowtext{background:linear-gradient(100deg,#e8fbf7 10%,#5eead4 38%,#67e8f9 55%,#e8fbf7 85%);
background-size:220% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;
animation:glimmer 7s linear infinite}
@keyframes glimmer{to{background-position:-220% 0}}
/* cards ---------------------------------------------------------------- */
.card{position:relative;background:linear-gradient(180deg,var(--panel),var(--panel2));
border:1px solid var(--line);border-radius:var(--r);padding:18px 20px;margin-bottom:16px;
box-shadow:0 20px 50px rgba(0,0,0,.45),inset 0 1px 0 rgba(255,255,255,.03);
backdrop-filter:blur(14px) saturate(120%);-webkit-backdrop-filter:blur(14px) saturate(120%);
transition:border-color .35s var(--ease),transform .35s var(--ease),box-shadow .35s var(--ease);
will-change:transform}
.card::before{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;
background:radial-gradient(420px circle at var(--mx,50%) var(--my,0%),rgba(45,212,191,.13),transparent 62%);
opacity:0;transition:opacity .4s var(--ease)}
.card:hover::before{opacity:1}
.card:hover{border-color:var(--line2);transform:translateY(-2px);box-shadow:0 26px 60px rgba(0,0,0,.5),0 0 0 1px rgba(45,212,191,.08)}
.card.hero{padding:24px 22px;overflow:hidden}
.card.hero::after{content:"";position:absolute;top:-1px;left:6%;right:6%;height:1px;
background:linear-gradient(90deg,transparent,rgba(103,232,249,.85),transparent);
background-size:40% 100%;background-repeat:no-repeat;animation:beam 4.8s linear infinite}
@keyframes beam{0%{background-position:-40% 0}100%{background-position:140% 0}}
.reveal{animation:rise .65s var(--ease) both}
.reveal:nth-child(2){animation-delay:.05s}.reveal:nth-child(3){animation-delay:.1s}
.reveal:nth-child(4){animation-delay:.15s}.reveal:nth-child(5){animation-delay:.2s}
.reveal:nth-child(6){animation-delay:.25s}.reveal:nth-child(7){animation-delay:.3s}
@keyframes rise{from{opacity:0;transform:translateY(16px) scale(.985);filter:blur(4px)}
to{opacity:1;transform:none;filter:none}}
/* stats ---------------------------------------------------------------- */
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px}
.stat{position:relative;overflow:hidden;background:linear-gradient(160deg,rgba(9,24,29,.85),rgba(5,13,17,.9));
border:1px solid var(--line);border-radius:14px;padding:13px 15px;transition:.3s var(--ease);min-width:0}
.stat:hover{border-color:var(--line2);transform:translateY(-2px)}
.stat b{display:block;font-size:26px;line-height:1.35;font-weight:800;
background:linear-gradient(135deg,#e8fbf7,#5eead4);-webkit-background-clip:text;background-clip:text;color:transparent}
.stat b.small{font-size:14px;font-weight:700;letter-spacing:-.2px;
font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
direction:ltr;text-align:right;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
padding-top:8px;line-height:1.9}
.stat span{font-size:11.5px;color:var(--mut)}
.stat::after{content:"";position:absolute;left:0;right:0;bottom:0;height:2px;
background:linear-gradient(90deg,transparent,#2dd4bf,transparent);transform:scaleX(0);transform-origin:center;transition:transform .5s var(--ease)}
.stat:hover::after{transform:scaleX(1)}
/* forms ---------------------------------------------------------------- */
form{margin:0}
.row{display:grid;grid-template-columns:repeat(auto-fit,minmax(155px,1fr));gap:10px;align-items:end}
label{display:block;font-size:11.5px;color:var(--mut);margin-bottom:5px}
input,select,textarea{width:100%;padding:9px 12px;border-radius:11px;border:1px solid var(--line);
background:rgba(4,12,16,.82);color:var(--txt);font:inherit;font-size:13px;outline:none;
transition:border-color .25s,box-shadow .25s,background .25s}
textarea{min-height:96px;resize:vertical;line-height:1.7}
input::placeholder,textarea::placeholder{color:#54706e}
input:hover,select:hover,textarea:hover{border-color:rgba(153,246,228,.28)}
input:focus,select:focus,textarea:focus{border-color:var(--line2);background:rgba(6,16,21,.95);
box-shadow:0 0 0 3px rgba(45,212,191,.13),0 0 18px rgba(45,212,191,.12)}
/* buttons -------------------------------------------------------------- */
.btn{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:6px;
padding:9px 16px;border-radius:11px;border:1px solid var(--line2);overflow:hidden;
background:rgba(45,212,191,.09);color:#c4f7ef;font:inherit;font-size:13px;font-weight:600;
cursor:pointer;text-decoration:none;transition:transform .25s var(--ease),background .25s,border-color .25s,box-shadow .25s;
-webkit-tap-highlight-color:transparent}
.btn::after{content:"";position:absolute;top:0;bottom:0;left:-140%;width:55%;
background:linear-gradient(100deg,transparent,rgba(255,255,255,.34),transparent);
transform:skewX(-18deg);transition:left .65s var(--ease);pointer-events:none}
.btn:hover{background:rgba(45,212,191,.18);transform:translateY(-1px);color:#e6fffb}
.btn:hover::after{left:150%}
.btn:active{transform:translateY(0) scale(.985)}
.btn.primary{background:var(--acc);color:#03130f;border-color:transparent;
box-shadow:0 12px 28px rgba(45,212,191,.28),inset 0 1px 0 rgba(255,255,255,.35)}
.btn.primary:hover{box-shadow:0 16px 36px rgba(45,212,191,.4),inset 0 1px 0 rgba(255,255,255,.45)}
.btn.sm{padding:5px 11px;font-size:12px;border-radius:9px}
.btn.ghost{background:transparent;border-color:var(--line)}
.btn.danger{background:rgba(255,84,112,.1);border-color:rgba(255,84,112,.42);color:#ffb3c0}
.btn.danger:hover{background:rgba(255,84,112,.18)}
.btn.copied{border-color:#2dd4bf;color:#03130f;background:#2dd4bf}
.badge{font-size:10.5px;padding:2px 9px;border-radius:999px;border:1px solid var(--line);
color:#9df3e2;background:rgba(45,212,191,.07);letter-spacing:.2px}
.badge.cyan{border-color:rgba(103,232,249,.35);color:#a5f3fc;background:rgba(34,211,238,.08)}
.badge.danger{border-color:rgba(255,84,112,.45);color:#ffb3c0;background:rgba(255,84,112,.1)}
.badge.warn{border-color:rgba(250,204,21,.4);color:#fde68a;background:rgba(250,204,21,.08)}
.meter{height:7px;border-radius:999px;background:rgba(94,234,212,.1);overflow:hidden;
margin-top:7px;border:1px solid var(--line);max-width:420px}
.meter i{display:block;height:100%;border-radius:999px;
background:linear-gradient(90deg,#0f766e,#2dd4bf 55%,#67e8f9);transition:width .5s var(--ease)}
.meter.hot i{background:linear-gradient(90deg,#f59e0b,#ff5470)}
.usage{margin-top:7px;font-size:11.5px;color:var(--mut);line-height:1.9}
.usage b{color:#d9fbf5;font-weight:700}
.limit-actions{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:8px}
.limit-note{font-size:11px;color:var(--mut);margin:8px 0 0;line-height:1.8}
/* inbound / client ----------------------------------------------------- */
.inbound{border:1px solid var(--line);border-radius:15px;padding:14px 16px;margin-bottom:12px;
background:linear-gradient(170deg,rgba(8,20,25,.7),rgba(4,11,15,.75));
transition:border-color .3s var(--ease),box-shadow .3s var(--ease)}
.inbound:hover{border-color:rgba(153,246,228,.3);box-shadow:0 14px 34px rgba(0,0,0,.35)}
.inbound-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;flex-wrap:wrap}
.clients{margin-top:14px;display:grid;gap:10px;min-width:0}
.client{position:relative;border:1px solid var(--line);border-radius:13px;padding:11px 13px;
background:rgba(6,17,22,.6);transition:.3s var(--ease);min-width:0}
.client:hover{border-color:rgba(153,246,228,.3);background:rgba(8,22,27,.75)}
.client-top{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.links{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;margin-top:9px;min-width:0}
.linkline{display:flex;gap:6px;align-items:center;flex-wrap:wrap;min-width:0}
.linkline .btn{flex:0 0 auto}
.linkline code{flex:1 1 0;min-width:0;max-width:100%;overflow:hidden;text-overflow:ellipsis;
white-space:nowrap;transition:border-color .2s,background .2s}
.linkline:hover code{border-color:rgba(153,246,228,.35);background:rgba(45,212,191,.13)}
details{margin-top:8px}
summary{cursor:pointer;font-size:12px;color:var(--mut);transition:color .2s;list-style:none;
display:inline-flex;align-items:center;gap:6px}
summary::-webkit-details-marker{display:none}
summary::before{content:"+";display:inline-grid;place-items:center;width:16px;height:16px;
border-radius:5px;border:1px solid var(--line);font-size:12px;line-height:1;color:#9df3e2}
details[open]>summary::before{content:"\u2212"}
summary:hover{color:#c4f7ef}
.ipgrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(205px,1fr));gap:8px;margin-top:9px}
.ip{display:flex;align-items:center;justify-content:space-between;gap:8px;border:1px solid var(--line);
border-radius:11px;padding:8px 10px;background:rgba(5,15,19,.65);font-size:12px;
min-width:0;transition:.25s var(--ease)}
.ip:hover{border-color:rgba(153,246,228,.32);transform:translateY(-1px);background:rgba(7,20,24,.8)}
.ip b{direction:ltr;font-weight:700;font-family:ui-monospace,Menlo,Consolas,monospace}
.alert{padding:10px 15px;border-radius:12px;margin-bottom:12px;font-size:13px;border:1px solid;
animation:rise .4s var(--ease) both}
.alert.err{background:rgba(255,84,112,.09);border-color:rgba(255,84,112,.42);color:#ffb3c0}
.alert.ok{background:rgba(47,217,138,.09);border-color:rgba(47,217,138,.36);color:#9ef0c8}
.foot{text-align:center;color:var(--mut);font-size:11.5px;margin-top:24px;letter-spacing:.2px}
.credit{display:inline-flex;align-items:center;justify-content:center;gap:8px;
border:1px solid var(--line);border-radius:999px;padding:5px 13px 5px 11px;
background:rgba(45,212,191,.05);font-size:11.5px;transition:.3s var(--ease)}
.credit:hover{border-color:var(--line2);background:rgba(45,212,191,.1)}
.credit img{width:20px;height:20px;object-fit:contain;opacity:.95;
filter:drop-shadow(0 0 6px rgba(94,234,212,.5))}
.credit b{color:#d9fbf5;font-weight:700}
.tiny{font-size:10.5px;opacity:.6;margin-top:7px}
.wsbox{display:flex;align-items:center;gap:8px;flex-wrap:wrap;border:1px dashed rgba(153,246,228,.25);
border-radius:12px;padding:9px 12px;background:rgba(34,211,238,.05);margin-top:10px}
/* toast ---------------------------------------------------------------- */
#toast{position:fixed;bottom:26px;left:50%;transform:translate(-50%,24px);z-index:50;
padding:10px 20px;border-radius:12px;font-size:13px;font-weight:600;color:#03130f;
background:linear-gradient(135deg,#5eead4,#22d3ee);box-shadow:0 16px 40px rgba(34,211,238,.35);
opacity:0;pointer-events:none;transition:opacity .3s var(--ease),transform .3s var(--ease)}
#toast.show{opacity:1;transform:translate(-50%,0)}
/* login ---------------------------------------------------------------- */
.auth{min-height:74vh;display:grid;place-items:center;padding:10px 0}
.auth .card{width:100%;max-width:430px;margin:0;padding:26px 24px}
.auth .mark{margin:0 auto 12px;width:56px;height:56px;border-radius:18px}
.auth .mark img,.auth .mark svg{width:40px;height:40px}
.auth h1{text-align:center;font-size:20px}
.auth .muted{text-align:center;display:block;margin-bottom:16px}
.brand-tag{text-align:center;font-size:10.5px;letter-spacing:4px;color:#9df3e2;margin:2px 0 6px;font-weight:700}
@media(max-width:560px){.wrap{padding:16px 12px 34px}.card{padding:15px 14px;border-radius:15px}
h1{font-size:20px}.stat b{font-size:22px}.card.hero{padding:18px 15px}
.grid{grid-template-columns:1fr 1fr}}
@media(prefers-reduced-motion:reduce){*{animation-duration:.01ms!important;animation-iteration-count:1!important;
transition-duration:.01ms!important}.card:hover{transform:none}}
`;

function layout(title, body, options = {}) {
  return `<!doctype html>
<html lang="fa">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="theme-color" content="#04070d">
<meta name="application-name" content="Xray Panel">
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<title>${esc(title)}</title>
<style>${CSS}</style>
</head>
<body>
<div class="aurora"><i></i><i></i><i></i></div>
<div class="mesh"></div>
<div class="grain"></div>
<div class="wrap">
  <div class="top">
    <a class="brand" href="/">
      <span class="mark">${PANEL_ICON}</span>
      <span>XRAY PANEL<small>پنل مدیریت اتصال و اشتراک</small></span>
    </a>
    ${options.topRight || `<span class="dot">آنلاین</span>`}
  </div>
  ${body}
  <div class="foot">
    <span class="credit"><img src="/logo.png" alt="" width="20" height="20"><span>ساخته‌شده توسط <b>Parsatech0</b></span></span>
    <div class="tiny">Cloudflare Workers · KV · ${new Date().getFullYear()}</div>
  </div>
</div>
<div id="toast" role="status" aria-live="polite"></div>
<script>
(function () {
  var toast = document.getElementById("toast");
  function flash(message) {
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(window.__panelToast);
    window.__panelToast = setTimeout(function () { toast.classList.remove("show"); }, 1700);
  }
  document.addEventListener("click", async function (event) {
    var button = event.target.closest("[data-copy]");
    if (!button) return;
    var text = button.getAttribute("data-copy") || "";
    try {
      await navigator.clipboard.writeText(text);
    } catch (error) {
      var area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      try { document.execCommand("copy"); } catch (ignored) {}
      area.remove();
    }
    var old = button.textContent;
    button.textContent = "کپی شد ✓";
    button.classList.add("copied");
    setTimeout(function () { button.textContent = old; button.classList.remove("copied"); }, 1400);
    flash("در کلیپ‌بورد کپی شد");
  });
  document.querySelectorAll(".card").forEach(function (card) {
    card.addEventListener("pointermove", function (event) {
      var box = card.getBoundingClientRect();
      card.style.setProperty("--mx", (event.clientX - box.left) + "px");
      card.style.setProperty("--my", (event.clientY - box.top) + "px");
    });
  });
  document.querySelectorAll("[data-count]").forEach(function (node) {
    var target = parseInt(node.getAttribute("data-count"), 10) || 0;
    if (target <= 0) return;
    var start = 0;
    node.textContent = "0";
    function step(time) {
      if (!start) start = time;
      var progress = Math.min((time - start) / 850, 1);
      var eased = 1 - Math.pow(1 - progress, 3);
      node.textContent = String(Math.round(target * eased));
      if (progress < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  });
})();
</script>
</body>
</html>`;
}

function renderLogin(error) {
  return layout(
    "ورود | Xray Panel",
    `<div class="auth">
      <div class="card reveal">
        <span class="mark">${PANEL_ICON}</span>
        <div class="brand-tag">XRAY PANEL</div>
        <h1><span class="glowtext">ورود به پنل</span></h1>
        <span class="muted">رمز عبوری که هنگام انتشار ساخته شد را وارد کنید.</span>
        ${error ? `<div class="alert err">${esc(error)}</div>` : ""}
        <form method="POST" action="/login">
          <label>رمز عبور</label>
          <input type="password" name="password" autofocus required autocomplete="current-password" placeholder="••••••••">
          <div style="margin-top:14px"><button class="btn primary" type="submit" style="width:100%">ورود</button></div>
        </form>
      </div>
    </div>`,
  );
}

function renderDashboard(state, csrf, url, error = "") {
  const host = url.hostname;
  const msg = url.searchParams.get("msg");
  const skipped = Number(url.searchParams.get("skip") || 0) || 0;
  const flash =
    msg === "inbound" ? "اینباند ساخته شد." :
    msg === "client" ? "کاربر ساخته شد." :
    msg === "updated" ? "اینباند به‌روزرسانی شد." :
    msg === "deleted" ? "حذف شد." :
    msg === "limits" ? "محدودیت‌های کاربر ذخیره شد." :
    msg === "extend" ? "اشتراک کاربر تمدید شد." :
    msg === "toggle" ? "وضعیت کاربر تغییر کرد." :
    msg === "usage" ? "شمارندهٔ مصرف کاربر صفر شد." :
    msg === "ips" ? `فهرست آی‌پی تمیز ذخیره شد (${state.cleanIps.length} آی‌پی).${skipped ? ` ${skipped} مورد نامعتبر نادیده گرفته شد.` : ""}` :
    msg === "ipsreset" ? "فهرست به آی‌پی‌های پیش‌فرض برگشت." : "";

  const inboundCards = state.inbounds.length
    ? state.inbounds.map((inbound) => inboundCard(inbound, csrf, host, state)).join("")
    : `<div class="card reveal" style="text-align:center;padding:34px 20px">
         <h3 style="font-size:15px">هنوز اینباندی نساخته‌اید</h3>
         <p class="muted" style="margin:0">فرم بالا را پر کنید تا اولین مسیر WS و لینک‌های اشتراک ساخته شود.</p>
       </div>`;

  return layout(
    "Xray Panel — داشبورد",
    `<div class="card hero reveal" style="display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap">
      <div>
        <h1 style="margin-bottom:4px"><span class="glowtext">داشبورد</span></h1>
        <span class="muted">مدیریت اینباندها، کاربران و لینک‌های اشتراک — همه روی لبهٔ کلادفلر.</span>
      </div>
      <span class="dot" dir="ltr">${state.inbounds.length} inbound · ${countClients(state)} client · ${countActiveClients(state)} active</span>
    </div>
    ${error ? `<div class="alert err">${esc(error)}</div>` : ""}
    ${flash ? `<div class="alert ok">${esc(flash)}</div>` : ""}
    <div class="grid reveal">
      <div class="stat"><b data-count="${state.inbounds.length}">${state.inbounds.length}</b><span>اینباند فعال</span></div>
      <div class="stat"><b data-count="${countClients(state)}">${countClients(state)}</b><span>کاربر</span></div>
      <div class="stat"><b data-count="${countActiveClients(state)}">${countActiveClients(state)}</b><span>اشتراک فعال</span></div>
      <div class="stat">
        <b class="small" title="${esc(host)}">${esc(host)}</b>
        <span>دامنهٔ عمومی (SNI / Host)</span>
      </div>
    </div>
    <div class="card reveal" style="margin-top:16px">
      <h2>اینباند جدید</h2>
      <p class="muted" style="margin-top:0">اگر <b>مقصد</b> را خالی بگذارید، خودِ این ورکر به‌عنوان سرور <code>VLESS</code> کار می‌کند و
      به هیچ سرور Xray جداگانه‌ای نیاز نیست (حالت لبه). اگر سرور Xray دارید، مقصد را مثل
      <code>xray.example.com:443</code> وارد کنید تا ترافیک به همان مسیر <code>ws</code> رله شود.</p>
      <form method="POST" action="/inbounds">
        <input type="hidden" name="csrf" value="${csrf}">
        <div class="row">
          <div><label>نام</label><input name="remark" placeholder="main-ws" required autocomplete="off"></div>
          <div><label>پروتکل</label><select name="protocol">
            <option value="vless">VLESS</option><option value="vmess">VMess</option><option value="trojan">Trojan</option>
          </select></div>
          <div><label>مقصد Xray (اختیاری)</label><input name="remote" dir="ltr" placeholder="خالی = حالت لبه" autocomplete="off"></div>
          <div><label>مسیر WS</label><input name="path" dir="ltr" value="/ws" required autocomplete="off"></div>
          <div><button class="btn primary" type="submit">ساخت اینباند</button></div>
        </div>
      </form>
    </div>
    ${inboundCards}
    ${cleanIpsCard(state, csrf)}
    <div class="card reveal">
      <h3>اشتراک چگونه کار می‌کند؟</h3>
      <p class="muted" style="margin:0">لینک اشتراک هر کاربر به شکل
      <code>https://${esc(host)}/sub/&lt;token&gt;</code> است و خروجی base64 می‌دهد؛
      آن را در v2rayNG / Nekoray / Streisand وارد کنید. نسخهٔ خوانا:
      <code>/sub/&lt;token&gt;/view</code>. لینک‌ها از دامنهٔ همین پنل به‌عنوان SNI/Host
      استفاده می‌کنند و مسیر <code>ws</code> هر اینباند را یا روی لبه پردازش می‌کنند
      (حالت لبه) یا به مقصد Xray شما رله می‌کنند.</p>
    </div>`,
    { topRight: `<span class="dot" dir="ltr">${state.inbounds.length} inbound</span><a class="btn sm" href="/logout">خروج</a>` },
  );
}

function cleanIpsCard(state, csrf) {
  const custom = Array.isArray(state.cleanIps) ? state.cleanIps : [];
  const ips = activeIps(state);
  const isCustom = custom.length > 0;
  return `<div class="card reveal" id="clean-ips" style="margin-top:16px">
    <div class="inbound-head">
      <div>
        <h2 style="margin:0">آی‌پی‌های تمیز <span class="badge cyan" dir="ltr">${ips.length} IP</span> ${isCustom ? `<span class="badge">لیست سفارشی</span>` : `<span class="badge">پیش‌فرض</span>`}</h2>
        <div class="muted">هر کاربر برای هر آی‌پی، یک لینک اتصال جایگزین می‌گیرد؛ SNI و Host روی دامنهٔ عمومی همین پنل می‌ماند.</div>
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap">
        <a class="btn sm primary" href="${IP_SCANNER_DOWNLOAD_URL}" target="_blank" rel="noopener">دانلود IP Scanner</a>
        <a class="btn sm" href="${IP_SCANNER_URL}" target="_blank" rel="noopener">مخزن IP Scanner</a>
      </div>
    </div>
    <p class="muted" style="margin:10px 0 8px">
      با <b>IP Scanner</b> — ابزار متن‌باز و رایگان برای ویندوز، لینوکس، مک و اندروید — آی‌پی‌های تمیز را از شبکهٔ خودتان پیدا کنید.
      خروجی <code dir="ltr">TXT</code> آن را در کادر زیر بچسبانید (هر خط یک <code dir="ltr">ip:port</code> یا <code dir="ltr">ip</code>) تا لینک‌های اشتراک کاربران با همان آی‌پی‌ها ساخته شود.
    </p>
    <form method="POST" action="/ips/import">
      <input type="hidden" name="csrf" value="${csrf}">
      <label>لیست آی‌پی تمیز (هر خط یکی؛ حداکثر ${MAX_CLEAN_IPS} آی‌پی)</label>
      <textarea name="ips" rows="5" dir="ltr" placeholder="104.16.132.229:443&#10;172.64.180.10:443&#10;# IPv6: [2606:4700:3030::1]:443"></textarea>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
        <button class="btn primary" type="submit">ذخیرهٔ لیست آی‌پی</button>
        ${isCustom ? `<button class="btn" type="submit" formaction="/ips/reset" formnovalidate onclick="return confirm('فهرست سفارشی حذف و ${DEFAULT_IPS.length} آی‌پی پیش‌فرض برگردد؟')">بازگشت به لیست پیش‌فرض</button>` : ""}
      </div>
    </form>
  </div>`;
}

function inboundCard(inbound, csrf, host, state) {
  const clients = inbound.clients.length
    ? inbound.clients.map((client) => clientCard(inbound, client, csrf, host, state)).join("")
    : `<p class="muted" style="margin:0">کاربری ندارد.</p>`;

  return `<div class="card reveal">
    <div class="inbound-head">
      <div>
        <h2 style="margin:0">${esc(inbound.remark)} <span class="badge cyan">${esc(inbound.protocol.toUpperCase())}</span></h2>
        <div class="muted">
          ${inbound.remote
            ? `مقصد <code dir="ltr">${esc(inbound.remote)}</code> ·`
            : `<span class="badge cyan">EDGE</span> حالت لبه ·`}
          مسیر <code dir="ltr">${esc(inbound.path)}</code>
        </div>
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap">
        <button class="btn sm" type="button" data-copy="wss://${esc(host)}${esc(inbound.path)}">کپی آدرس WS</button>
        <form method="POST" action="/inbounds/${esc(inbound.id)}/delete"
              onsubmit="return confirm('این اینباند و کاربرانش حذف شوند؟')">
          <input type="hidden" name="csrf" value="${csrf}">
          <button class="btn sm danger" type="submit">حذف</button>
        </form>
      </div>
    </div>

    <div class="wsbox">
      <span class="muted" style="font-size:11.5px">آدرس اتصال</span>
      <code dir="ltr" style="flex:1;min-width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">wss://${esc(host)}${esc(inbound.path)}</code>
    </div>

    <details>
      <summary>ویرایش اینباند</summary>
      <form method="POST" action="/inbounds/${esc(inbound.id)}/update" style="margin-top:10px">
        <input type="hidden" name="csrf" value="${csrf}">
        <div class="row">
          <div><label>نام</label><input name="remark" value="${esc(inbound.remark)}" required></div>
          <div><label>پروتکل</label><select name="protocol">
            ${["vless", "vmess", "trojan"].map((p) =>
              `<option value="${p}"${p === inbound.protocol ? " selected" : ""}>${p.toUpperCase()}</option>`,
            ).join("")}
          </select></div>
          <div><label>مقصد</label><input name="remote" dir="ltr" value="${esc(inbound.remote)}" placeholder="خالی = حالت لبه"></div>
          <div><label>مسیر WS</label><input name="path" dir="ltr" value="${esc(inbound.path)}" required></div>
          <div><button class="btn" type="submit">ذخیره</button></div>
        </div>
      </form>
    </details>

    <div class="clients">${clients}</div>

    <form method="POST" action="/inbounds/${esc(inbound.id)}/clients" style="margin-top:12px">
      <input type="hidden" name="csrf" value="${csrf}">
      <div class="row">
        <div><label>کاربر جدید (ایمیل / شناسه)</label>
          <input name="email" placeholder="alice" required autocomplete="off" dir="ltr" style="text-align:left"></div>
        <div><label>مدت اعتبار (روز)</label>
          <input name="days" inputmode="numeric" placeholder="مثلاً 30؛ خالی = نامحدود" autocomplete="off"></div>
        <div><label>حجم مجاز (GB)</label>
          <input name="limitGB" inputmode="decimal" placeholder="خالی = نامحدود" autocomplete="off" dir="ltr"></div>
        <div><button class="btn primary" type="submit">افزودن کاربر</button></div>
      </div>
    </form>
  </div>`;
}

function clientCard(inbound, client, csrf, host, state) {
  const { main, ips } = linksFor(inbound, client, host, state);
  const sub = `https://${host}/sub/${client.token}`;
  const subView = `${sub}/view`;
  const ipsUrl = `${sub}/ips`;
  const allIps = ips.map((item) => item.link).join("\n");
  const st = clientState(client);
  const enabled = client.enabled !== false;
  const expiresValue = client.expiresAt ? String(client.expiresAt).slice(0, 10) : "";
  const limitValue = st.hasLimit ? String(Number((st.limit / GB_BYTES).toFixed(2))) : "";
  const id = esc(client.id);

  return `<div class="client">
    <div class="client-top">
      <div><strong>${esc(client.email)}</strong> <span class="badge">${esc(inbound.protocol)}</span> ${clientBadges(client)}</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap">
        <a class="btn sm" href="${esc(subView)}" target="_blank" rel="noopener">صفحهٔ اشتراک</a>
        <a class="btn sm" href="${esc(ipsUrl)}" target="_blank" rel="noopener">لیست IP‌ها</a>
        <form method="POST" action="/clients/${id}/delete"
              onsubmit="return confirm('این کاربر حذف شود؟')">
          <input type="hidden" name="csrf" value="${csrf}">
          <button class="btn sm danger" type="submit">حذف</button>
        </form>
      </div>
    </div>
    <div class="muted">UUID <code dir="ltr">${esc(client.uuid)}</code></div>
    <div class="usage">${usageLine(client)}</div>
    ${usageMeter(client)}

    <div class="links">
      <div class="linkline">
        <code dir="ltr" title="${esc(main)}">${esc(main)}</code>
        <button class="btn sm" type="button" data-copy="${esc(main)}">کپی لینک</button>
      </div>
      <div class="linkline">
        <code dir="ltr" title="${esc(sub)}">${esc(sub)}</code>
        <button class="btn sm primary" type="button" data-copy="${esc(sub)}">کپی اشتراک</button>
      </div>
    </div>

    <details>
      <summary>محدودیت‌ها، تمدید و وضعیت</summary>
      <form method="POST" action="/clients/${id}/limits" style="margin-top:10px">
        <input type="hidden" name="csrf" value="${csrf}">
        <div class="row">
          <div><label>تاریخ انقضا (UTC)</label>
            <input type="date" name="expires" value="${esc(expiresValue)}" dir="ltr"></div>
          <div><label>یا مدت اعتبار از الان (روز)</label>
            <input name="days" inputmode="numeric" placeholder="مثلاً 30" autocomplete="off"></div>
          <div><label>حجم مجاز (گیگابایت)</label>
            <input name="limitGB" inputmode="decimal" value="${esc(limitValue)}" placeholder="خالی یا 0 = نامحدود" autocomplete="off" dir="ltr"></div>
          <div><button class="btn primary" type="submit">ذخیرهٔ محدودیت‌ها</button></div>
        </div>
        <p class="limit-note">اگر «مدت اعتبار از الان» را پر کنید، تاریخ انقضا از همین لحظه حساب می‌شود. خالی گذاشتن هر دو یعنی بدون تاریخ انقضا؛ «0» در حجم یعنی نامحدود. اعمال محدودیت‌ها روی اتصال‌های حالت لبه (VLESS) آنی است.</p>
      </form>
      <form method="POST" action="/clients/${id}/extend" class="limit-actions">
        <input type="hidden" name="csrf" value="${csrf}">
        <span class="muted" style="font-size:11.5px">تمدید سریع:</span>
        ${[1, 7, 30].map((days) => `<button class="btn sm" type="submit" name="days" value="${days}">+${days} روز</button>`).join("")}
      </form>
      <div class="limit-actions">
        <form method="POST" action="/clients/${id}/toggle">
          <input type="hidden" name="csrf" value="${csrf}">
          <button class="btn sm ${enabled ? "danger" : "primary"}" type="submit">${enabled ? "غیرفعال کردن" : "فعال کردن"}</button>
        </form>
        <form method="POST" action="/clients/${id}/reset-usage" onsubmit="return confirm('شمارندهٔ مصرف این کاربر صفر شود؟')">
          <input type="hidden" name="csrf" value="${csrf}">
          <button class="btn sm ghost" type="submit">صفر کردن مصرف</button>
        </form>
      </div>
    </details>

    <details>
      <summary>اتصال از طریق آی‌پی (${ips.length})</summary>
      <div class="ipgrid">
        ${ips.map((item) => `<div class="ip">
          <span><b dir="ltr">${esc(item.address)}</b><br><span class="muted">${esc(item.label)}</span></span>
          <button class="btn sm" type="button" data-copy="${esc(item.link)}">کپی</button>
        </div>`).join("")}
      </div>
      <div style="margin-top:8px">
        <button class="btn sm ghost" type="button" data-copy="${esc(allIps)}">کپی همهٔ آی‌پی‌ها</button>
      </div>
    </details>
  </div>`;
}

function renderSubView(inbound, client, main, ips, host) {
  const subBase = `https://${host}/sub/${client.token}`;
  const ipsUrl = `${subBase}/ips`;
  const ipsJsonUrl = `${ipsUrl}?format=json`;
  const ipLines = ips.map((item) => `${item.address}:${item.port}`).join("\n");
  const rows = [main, ...ips.map((item) => item.link)]
    .map((link, index) => `<div class="linkline">
      <code dir="ltr" title="${esc(link)}">${esc(link)}</code>
      <button class="btn sm" type="button" data-copy="${esc(link)}">کپی</button>
      <span class="muted">${index === 0 ? "اصلی" : `IP ${esc(ips[index - 1].address)}`}</span>
    </div>`)
    .join("");
  const ipCards = ips.map((item) => `<div class="ip">
      <span dir="ltr"><b>${esc(item.address)}:${item.port}</b><br><span class="muted">${esc(item.label)}</span></span>
      <button class="btn sm" type="button" data-copy="${esc(item.address)}:${item.port}">کپی IP</button>
    </div>`).join("");

  return layout(
    `اشتراک ${client.email} | Xray Panel`,
    `<div class="card hero reveal">
      <h1><span class="glowtext">${esc(inbound.remark)}</span> — ${esc(client.email)}</h1>
      <p class="muted">دامنهٔ عمومی: <code dir="ltr">${esc(host)}</code> ·
      مسیر <code dir="ltr">${esc(inbound.path)}</code> ·
      پروتکل <code>${esc(inbound.protocol)}</code></p>
      <p class="muted" style="margin:6px 0 0">${clientBadges(client)}</p>
      <div class="usage">${usageLine(client)}</div>

      <div class="card" style="margin-top:14px">
        <h2 style="margin:0 0 8px">آی‌پی‌های تمیز (${ips.length})</h2>
        <p class="muted" style="margin-top:0">این آی‌پی‌ها روی پورت مشخص‌شده (پیش‌فرض <code>${PUBLIC_PORT}</code>) با همان دامنهٔ <code dir="ltr">${esc(host)}</code> به‌عنوان SNI/Host کار می‌کنند.</p>
        <div class="linkline">
          <code dir="ltr" style="flex:1;min-width:180px">${esc(ipsUrl)}</code>
          <a class="btn sm" href="${esc(ipsUrl)}" target="_blank" rel="noopener">مشاهدهٔ لیست</a>
          <button class="btn sm" type="button" data-copy="${esc(ipsUrl)}">کپی لینک</button>
        </div>
        <div class="linkline">
          <code dir="ltr" style="flex:1;min-width:180px">${esc(ipsJsonUrl)}</code>
          <a class="btn sm ghost" href="${esc(ipsJsonUrl)}" target="_blank" rel="noopener">JSON</a>
        </div>
        <div class="ipgrid" style="margin-top:10px">${ipCards}</div>
        <div style="margin-top:8px">
          <button class="btn sm ghost" type="button" data-copy="${esc(ipLines)}">کپی همهٔ IP‌ها</button>
        </div>
      </div>

      <div class="links" style="margin-top:14px">${rows}</div>
      <p class="muted" style="margin-top:14px">لینک اشتراک (base64) را از دکمهٔ «کپی اشتراک» صفحهٔ پنل بردارید.</p>
    </div>
    <div class="card reveal" style="margin-top:14px">
      <h2 style="margin:0 0 6px">آی‌پی تمیز بیشتری می‌خواهید؟</h2>
      <p class="muted" style="margin-top:0">
        با <b>IP Scanner</b> — ابزار متن‌باز و رایگان برای ویندوز، لینوکس، مک و اندروید — آی‌پی‌های تمیز را از شبکهٔ خودتان پیدا کنید
        و برای افزودن به این پنل، خروجی <code dir="ltr">TXT</code> را در داشبورد پنل بچسبانید.
      </p>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <a class="btn sm primary" href="${IP_SCANNER_DOWNLOAD_URL}" target="_blank" rel="noopener">دانلود IP Scanner</a>
        <a class="btn sm" href="${IP_SCANNER_URL}" target="_blank" rel="noopener">مخزن GitHub</a>
      </div>
    </div>`,
    { topRight: `<span class="dot" dir="ltr">${ips.length + 1} endpoint</span>` },
  );
}

function renderBlocked(client, status) {
  return layout(
    "اشتراک غیرفعال | Xray Panel",
    `<div class="card hero reveal" style="text-align:center;padding:34px 22px">
      <h1><span class="glowtext">اشتراک غیرفعال است</span></h1>
      <p class="muted" style="margin:6px 0 10px">${esc(blockedMessage(status))}</p>
      <p class="muted" style="margin:0 0 10px">کاربر: <b dir="ltr">${esc(client.email)}</b>${status.hasExpiry ? ` · انقضا: <b dir="ltr">${formatDate(client.expiresAt)}</b>` : ""} · مصرف: <b dir="ltr">${formatBytes(status.used)}</b>${status.hasLimit ? ` از <b dir="ltr">${formatBytes(status.limit)}</b>` : ""}</p>
      <p class="muted" style="margin:0">برای فعال‌سازی مجدد با مدیر پنل تماس بگیرید.</p>
    </div>`,
  );
}

function renderNotFound() {
  return layout(
    "۴۰۴ | Xray Panel",
    `<div class="card hero reveal" style="text-align:center;padding:40px 22px">
      <h1 style="font-size:34px"><span class="glowtext">۴۰۴</span></h1>
      <p class="muted">این آدرس وجود ندارد.</p>
      <a class="btn" href="/">بازگشت</a></div>`,
  );
}
