import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup?version=3.0';

const DECODER = new TextDecoder('utf-8');

/**
 * Map WMO weather interpretation code + day/night flag to label, icon, and gradient mood.
 *
 * @param {number} code
 * @param {boolean} isDay
 * @returns {{label: string, iconName: string, mood: 'sunny'|'cloudy'|'rain'|'storm'|'snow'|'night'}}
 */
export function describeWmoCode(code, isDay) {
    if (code === 0) {
        return {
            label: isDay ? 'Sunny' : 'Clear Night',
            iconName: isDay ? 'weather-clear-symbolic' : 'weather-clear-night-symbolic',
            mood: isDay ? 'sunny' : 'night',
        };
    }
    if (code === 1) {
        return {
            label: isDay ? 'Mostly Sunny' : 'Mostly Clear',
            iconName: isDay ? 'weather-clear-symbolic' : 'weather-clear-night-symbolic',
            mood: isDay ? 'sunny' : 'night',
        };
    }
    if (code === 2) {
        return {
            label: 'Partly Cloudy',
            iconName: isDay ? 'weather-few-clouds-symbolic' : 'weather-few-clouds-night-symbolic',
            mood: isDay ? 'sunny' : 'night',
        };
    }
    if (code === 3) {
        return {
            label: 'Cloudy',
            iconName: 'weather-overcast-symbolic',
            mood: isDay ? 'cloudy' : 'night',
        };
    }
    if (code === 45 || code === 48) {
        return {
            label: 'Foggy',
            iconName: 'weather-fog-symbolic',
            mood: 'cloudy',
        };
    }
    if (code >= 51 && code <= 57) {
        return {
            label: 'Drizzle',
            iconName: 'weather-showers-scattered-symbolic',
            mood: 'rain',
        };
    }
    if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) {
        return {
            label: code === 65 || code === 82 ? 'Heavy Rain' : 'Rain',
            iconName: 'weather-showers-symbolic',
            mood: 'rain',
        };
    }
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
        return {
            label: 'Snow',
            iconName: 'weather-snow-symbolic',
            mood: 'snow',
        };
    }
    if (code >= 95) {
        return {
            label: 'Thunderstorm',
            iconName: 'weather-storm-symbolic',
            mood: 'storm',
        };
    }
    return {
        label: 'Clear',
        iconName: isDay ? 'weather-clear-symbolic' : 'weather-clear-night-symbolic',
        mood: isDay ? 'sunny' : 'night',
    };
}

function fetchJson(session, url, cancellable) {
    return new Promise((resolve, reject) => {
        const msg = Soup.Message.new('GET', url);
        if (!msg) {
            reject(new Error(`Invalid URL: ${url}`));
            return;
        }
        session.send_and_read_async(msg, GLib.PRIORITY_DEFAULT, cancellable, (sess, res) => {
            try {
                const bytes = sess.send_and_read_finish(res);
                const status = msg.get_status();
                if (status < 200 || status >= 300) {
                    reject(new Error(`HTTP ${status}`));
                    return;
                }
                const text = DECODER.decode(bytes.get_data());
                resolve(JSON.parse(text));
            } catch (e) {
                reject(e);
            }
        });
    });
}

/**
 * Search cities worldwide via Open-Meteo Geocoding API (for Preferences UI).
 *
 * @param {string} query
 * @param {Gio.Cancellable|null} cancellable
 * @returns {Promise<Array<{name: string, country: string, admin1: string, latitude: number, longitude: number}>>}
 */
export async function searchCities(query, cancellable = null) {
    const trimmed = query.trim();
    if (!trimmed)
        return [];

    const session = new Soup.Session({timeout: 10});
    session.user_agent = 'desktop-calendar-widget/1.0';
    try {
        const encoded = encodeURIComponent(trimmed);
        const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encoded}&count=8&language=en&format=json`;
        const data = await fetchJson(session, url, cancellable);
        const results = Array.isArray(data?.results) ? data.results : [];
        return results.map(r => ({
            name: r.name,
            country: r.country || '',
            admin1: r.admin1 || '',
            latitude: Number(r.latitude),
            longitude: Number(r.longitude),
        }));
    } finally {
        session.abort();
    }
}

/**
 * Fetches IP geolocation (when enabled) and live weather forecast from Open-Meteo.
 */
export class WeatherService {
    constructor() {
        this._session = new Soup.Session({timeout: 12});
        this._session.user_agent = 'desktop-calendar-widget/1.0';
        this._cancellable = null;
        this._cachedGeo = null;
    }

    /**
     * Fetch weather for current settings.
     *
     * @param {Gio.Settings} settings
     * @returns {Promise<{
     *   city: string,
     *   temp: number,
     *   high: number,
     *   low: number,
     *   condition: string,
     *   iconName: string,
     *   mood: string,
     *   isDay: boolean,
     * }>}
     */
    async fetchWeather(settings) {
        this._cancelPending();
        this._cancellable = new Gio.Cancellable();
        const cancellable = this._cancellable;

        let city = settings.get_string('weather-city') || 'Jakarta';
        let lat = settings.get_double('weather-lat');
        let lon = settings.get_double('weather-lon');

        if (settings.get_boolean('weather-auto-location')) {
            const geo = await this._resolveAutoLocation(cancellable);
            if (geo) {
                city = geo.city;
                lat = geo.lat;
                lon = geo.lon;
            }
        }

        const unit = settings.get_string('temperature-unit') === 'fahrenheit'
            ? 'fahrenheit'
            : 'celsius';

        const url =
            `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
            `&current=temperature_2m,weather_code,is_day` +
            `&daily=temperature_2m_max,temperature_2m_min` +
            `&temperature_unit=${unit}&timezone=auto&forecast_days=1`;

        const data = await fetchJson(this._session, url, cancellable);
        const current = data?.current ?? {};
        const daily = data?.daily ?? {};

        const temp = Math.round(Number(current.temperature_2m ?? 0));
        const high = Math.round(Number(daily.temperature_2m_max?.[0] ?? temp));
        const low = Math.round(Number(daily.temperature_2m_min?.[0] ?? temp));
        const code = Number(current.weather_code ?? 0);
        const isDay = Number(current.is_day ?? 1) === 1;
        const info = describeWmoCode(code, isDay);

        return {
            city,
            temp,
            high,
            low,
            condition: info.label,
            iconName: info.iconName,
            mood: info.mood,
            isDay,
        };
    }

    async _resolveAutoLocation(cancellable) {
        if (this._cachedGeo)
            return this._cachedGeo;

        try {
            const data = await fetchJson(
                this._session,
                'https://get.geojs.io/v1/ip/geo.json',
                cancellable
            );
            const lat = Number(data?.latitude);
            const lon = Number(data?.longitude);
            const city = (data?.city || data?.region || data?.country || '').trim();
            if (Number.isFinite(lat) && Number.isFinite(lon) && city) {
                this._cachedGeo = {city, lat, lon};
                return this._cachedGeo;
            }
        } catch (_e) {
            // Fall back silently to stored coordinates.
        }
        return null;
    }

    invalidateGeoCache() {
        this._cachedGeo = null;
    }

    _cancelPending() {
        if (this._cancellable) {
            this._cancellable.cancel();
            this._cancellable = null;
        }
    }

    destroy() {
        this._cancelPending();
        this._session?.abort();
        this._session = null;
        this._cachedGeo = null;
    }
}
