// Search index for the Settings page.
//
// One entry per user-facing setting. `id` matches the `data-setting`
// attribute on the row in Settings.vue (cards carry `data-setting-section`). `keywords` are the words people actually type when
// they don't know our label ("password", "telegram", "fahrenheit") — they
// matter more than fuzzy matching, so keep 3–8 per entry and prefer synonyms
// over spellings. `parent` ties a sub-option to the row it hangs off, so a
// match on either shows both.

export const SETTINGS_SECTIONS = {
  station: 'Location & Audio',
  storage: 'Storage',
  security: 'Security',
  detection: 'Detection',
  species: 'Species Filter',
  notifications: 'Notifications',
  integrations: 'Integrations',
  personalization: 'Personalization',
  management: 'Management',
  data: 'Data',
  system: 'System'
}

export const SETTINGS_INDEX = [
  // Location & Audio
  { id: 'location', section: 'station', label: 'Latitude & Longitude', description: 'Station position, used for the species list and timezone', keywords: ['location', 'coordinates', 'gps', 'lat', 'lon', 'position', 'map', 'timezone', 'time zone', 'where'] },
  { id: 'sources', section: 'station', label: 'Audio Sources', description: 'Microphones and RTSP streams to record from', keywords: ['microphone', 'mic', 'rtsp', 'stream', 'camera', 'input', 'usb', 'sound card', 'recording', 'add source'] },

  // Storage
  { id: 'storage', section: 'storage', label: 'Disk Usage & Auto-cleanup', description: 'How full the disk is and when old recordings are removed', keywords: ['disk', 'space', 'full', 'sd card', 'cleanup', 'retention', 'delete old', 'free'] },

  // Security
  { id: 'auth', section: 'security', label: 'Require Authentication', description: 'Protect features with a password', keywords: ['password', 'login', 'sign in', 'lock', 'protect', 'auth', 'private'] },
  { id: 'public_access', section: 'security', label: 'Allow Public Access', description: 'Show a limited view without login', keywords: ['public', 'guest', 'visitors', 'share', 'anonymous', 'view only'], requires: 'Turn on Require Authentication first' },
  { id: 'public_features', section: 'security', parent: 'public_access', label: 'Public Charts, Table, Live Feed', description: 'Extra pages visible without login', keywords: ['charts', 'table', 'live feed', 'public', 'guest'], requires: 'Turn on Allow Public Access first' },
  { id: 'change_password', section: 'security', label: 'Change Password', description: 'Set a new login password', keywords: ['password', 'change', 'new password'], requires: 'Turn on Require Authentication first' },
  { id: 'reset_password', section: 'security', label: 'Forgot Password', description: 'Reset with a RESET_PASSWORD file on the Pi', keywords: ['forgot', 'reset', 'lost', 'recover', 'password'] },

  // Detection
  { id: 'model', section: 'detection', label: 'Detection Model', description: 'BirdNET V2.4 or V3.0', keywords: ['birdnet', 'model', 'v2', 'v3', 'version', 'species count', 'ai'] },
  { id: 'sensitivity', section: 'detection', label: 'Sensitivity', description: 'Higher = more detections', keywords: ['sensitive', 'more detections', 'fewer detections', 'tuning'] },
  { id: 'confidence', section: 'detection', label: 'Confidence Threshold', description: 'Minimum confidence to report', keywords: ['cutoff', 'minimum', 'false positives', 'wrong', 'threshold', 'accuracy', 'score'] },
  { id: 'location_filter', section: 'detection', label: 'Location Filter', description: 'Higher = stricter location filtering', keywords: ['geomodel', 'range', 'occurrence', 'meta model', 'unlikely', 'region', 'threshold'] },
  { id: 'chunk_length', section: 'detection', label: 'Chunk Length', description: 'Length of each analysed recording', keywords: ['recording length', 'clip', 'duration', 'seconds', 'segment'] },
  { id: 'overlap', section: 'detection', label: 'Overlap', description: 'How much analysis windows overlap', keywords: ['window', 'analysis', 'overlap', 'sliding'] },
  { id: 'quiet_hours', section: 'detection', label: 'Quiet Hours', description: 'Pause recording and detection between set times', keywords: ['schedule', 'night', 'pause', 'sleep', 'stop', 'off hours', 'time'] },

  // Species Filter
  { id: 'allowed_species', section: 'species', label: 'Allowed Species', description: 'Only detect these species', keywords: ['whitelist', 'allow list', 'only', 'limit', 'species list'] },
  { id: 'blocked_species', section: 'species', label: 'Blocked Species', description: 'Never detect these species', keywords: ['blacklist', 'block', 'ignore', 'exclude', 'hide', 'mute', 'false positive'] },
  { id: 'included_species', section: 'species', label: 'Always Include Species', description: 'Detect even if unlikely for your location', keywords: ['force', 'always', 'include', 'rare', 'out of range'] },

  // Notifications
  { id: 'notification_services', section: 'notifications', label: 'Notification Services', description: 'Where alerts are sent (Apprise)', keywords: ['apprise', 'telegram', 'discord', 'email', 'ntfy', 'pushover', 'slack', 'mqtt', 'home assistant', 'webhook', 'push', 'alerts'] },
  { id: 'every_detection', section: 'notifications', label: 'Every Detection', description: 'Alert on each detection', keywords: ['all detections', 'each', 'alert', 'notify'] },
  { id: 'cooldown', section: 'notifications', parent: 'every_detection', label: 'Cooldown per Species', description: 'Limit repeat alerts for the same species', keywords: ['rate limit', 'spam', 'too many', 'throttle', 'repeat'] },
  { id: 'first_of_day', section: 'notifications', label: 'First of Day', description: 'First sighting of each species per day', keywords: ['daily', 'first', 'today', 'alert'] },
  { id: 'new_species', section: 'notifications', label: 'New Species', description: 'Species never seen before', keywords: ['lifer', 'first ever', 'new', 'alert'] },
  { id: 'rare_species', section: 'notifications', label: 'Rare Species', description: 'Species seen fewer than N times recently', keywords: ['uncommon', 'unusual', 'rare', 'alert'] },
  { id: 'rare_options', section: 'notifications', parent: 'rare_species', label: 'Rare Species Threshold', description: 'Fewer than N sightings in the past days', keywords: ['sightings', 'window', 'days', 'threshold'] },
  { id: 'audio_status', section: 'notifications', label: 'Audio Status Alerts', description: 'Alert when audio capture stops and recovers', keywords: ['offline', 'outage', 'mic down', 'stream lost', 'health', 'problem', 'silent'] },

  // Integrations
  { id: 'birdweather', section: 'integrations', label: 'BirdWeather Station ID', description: 'Share detections with BirdWeather.com', keywords: ['birdweather', 'upload', 'share', 'token', 'station id'] },

  // Personalization
  { id: 'station_name', section: 'personalization', label: 'Station Name', description: 'Shown in the navbar', keywords: ['name', 'title', 'label', 'rename'] },
  { id: 'site_url', section: 'personalization', label: 'Site URL', description: 'Public address used for links in notifications', keywords: ['domain', 'link', 'address', 'url', 'hostname', 'notification links'] },
  { id: 'bird_language', section: 'personalization', label: 'Bird Name Language', description: 'Language for bird names across the app', keywords: ['language', 'locale', 'translation', 'common names', 'german', 'french', 'spanish'] },
  { id: 'metric_units', section: 'personalization', label: 'Use Metric Units', description: 'Weather in °C, km/h, mm', keywords: ['units', 'celsius', 'fahrenheit', 'imperial', 'temperature', 'weather', 'mph'] },
  { id: 'clock_24h', section: 'personalization', label: 'Use 24-hour Clock', description: 'Show 14:30 instead of 2:30 PM', keywords: ['time format', '24h', '12h', 'am pm', 'clock'] },
  { id: 'normalize', section: 'personalization', label: 'Normalize Recording', description: 'Boost faint birds so clips are easier to hear', keywords: ['volume', 'loud', 'quiet', 'gain', 'amplify', 'faint', 'audio level'] },

  // Management
  { id: 'logs', section: 'management', label: 'System Logs', description: 'View service logs', keywords: ['logs', 'debug', 'errors', 'troubleshoot', 'diagnostics'] },
  { id: 'restart', section: 'management', label: 'Restart Services', description: 'Restart detection and web services', keywords: ['restart', 'reboot', 'reset', 'stuck'] },

  // Data
  { id: 'import', section: 'data', label: 'Import from BirdNET-Pi', description: 'Bring detections over from BirdNET-Pi', keywords: ['migrate', 'migration', 'import', 'birdnet-pi', 'old station'] },
  { id: 'export', section: 'data', label: 'Export as CSV', description: 'Download detections as a spreadsheet', keywords: ['download', 'backup', 'csv', 'excel', 'spreadsheet', 'zip'] },

  // System
  { id: 'update_channel', section: 'system', label: 'Try Experimental Features', description: 'Get newest features before stable release', keywords: ['beta', 'channel', 'latest', 'preview', 'experimental'] },
  { id: 'updates', section: 'system', label: 'Check for Updates', description: 'Update to the newest version', keywords: ['update', 'upgrade', 'version', 'release', 'new version'] },
  { id: 'repository', section: 'system', label: 'GitHub Repository', description: 'Source code, issues and docs', keywords: ['github', 'source', 'issues', 'bug report', 'help', 'docs'] }
]

const words = (s) => s.toLowerCase()
  .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .split(/[^a-z0-9°]+/).filter(Boolean)

const prepared = SETTINGS_INDEX.map((entry) => ({
  entry,
  label: words(entry.label),
  keywords: entry.keywords.flatMap(words),
  section: words(SETTINGS_SECTIONS[entry.section]),
  description: words(entry.description)
}))

// Every query word must prefix a word somewhere in the entry; where it lands
// sets the score (label beats keyword beats section beats description).
function scoreEntry (p, tokens) {
  let score = 0
  for (const t of tokens) {
    const hit = (list) => list.some((w) => w.startsWith(t))
    if (hit(p.label)) score += p.label.includes(t) ? 12 : 10
    else if (hit(p.keywords)) score += 6
    else if (hit(p.section)) score += 4
    else if (hit(p.description)) score += 2
    else return 0
  }
  return score
}

export function searchSettings (query) {
  const tokens = words(query)
  if (!tokens.length) return []
  return prepared
    .map((p) => ({ entry: p.entry, score: scoreEntry(p, tokens) }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((r) => r.entry)
}
