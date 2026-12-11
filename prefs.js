import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {searchCities} from './src/weatherService.js';

const SHADOW_MODES = [
    {nick: 'none', label: 'None (No Shadow)'},
    {nick: 'outside', label: 'Outside Drop Shadow'},
    {nick: 'inside', label: 'Inside Inner Shadow'},
];

const BLUR_STYLES = [
    {nick: 'gaussian', label: 'Gaussian Blur (Smooth Standard)'},
    {nick: 'frosted', label: 'Frosted Crystal (Fine Grain)'},
    {nick: 'liquid', label: 'Liquid Glass (Edge Refraction)'},
    {nick: 'motion', label: 'Motion Blur (Directional Streak)'},
    {nick: 'radial', label: 'Radial Zoom Blur'},
    {nick: 'box', label: 'Soft Mist (Box / Bokeh Blur)'},
];

const CALENDAR_THEMES = [
    {nick: 'light', label: 'Light (macOS Classic)'},
    {nick: 'dark', label: 'Dark'},
    {nick: 'glass', label: 'Translucent Glass'},
];

const WEEK_STARTS = [
    {nick: 'monday', label: 'Monday (M T W T F S S)'},
    {nick: 'sunday', label: 'Sunday (S M T W T F S)'},
];

const TEMP_UNITS = [
    {nick: 'celsius', label: 'Celsius (°C)'},
    {nick: 'fahrenheit', label: 'Fahrenheit (°F)'},
];

const ACCENT_PRESETS = [
    {label: 'Red', hex: '#ff3b30'},
    {label: 'Ubuntu Orange', hex: '#e95420'},
    {label: 'Blue', hex: '#0a84ff'},
    {label: 'Green', hex: '#30d158'},
    {label: 'Purple', hex: '#af52de'},
];

export default class DesktopCalendarWeatherPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        window.set_default_size(620, 700);

        window.add(this._buildWidgetsPage(window, settings));
        window.add(this._buildWeatherPage(settings));
    }

    _buildWidgetsPage(window, settings) {
        const page = new Adw.PreferencesPage({
            title: 'Widgets & Layout',
            icon_name: 'x-office-calendar-symbolic',
        });

        // --- Visibility & Layout ---
        const layoutGroup = new Adw.PreferencesGroup({
            title: 'Desktop Widgets',
            description: 'Drag widgets directly on your desktop to reposition them.',
        });

        layoutGroup.add(this._switchRow(
            settings,
            'show-calendar',
            'Show Calendar Widget',
            'Display the monthly calendar card on the desktop.'
        ));
        layoutGroup.add(this._switchRow(
            settings,
            'show-weather',
            'Show Weather Widget',
            'Display the live temperature & weather card on the desktop.'
        ));
        layoutGroup.add(this._switchRow(
            settings,
            'lock-position',
            'Lock Widget Position',
            'Prevent accidental dragging on the desktop.'
        ));

        layoutGroup.add(this._scaleRow(
            settings,
            'card-size',
            'Card Size (px)',
            null,
            136,
            240,
            2,
            [150, 170, 200, 220]
        ));
        layoutGroup.add(this._scaleRow(
            settings,
            'card-radius',
            'Corner Radius (px)',
            null,
            8,
            36,
            1,
            [12, 18, 22, 28]
        ));
        layoutGroup.add(this._scaleRow(
            settings,
            'widget-gap',
            'Gap Between Cards (px)',
            null,
            4,
            36,
            1,
            [8, 14, 20, 28]
        ));

        const resetRow = new Adw.ActionRow({
            title: 'Reset Desktop Position',
            subtitle: `Current: X=${settings.get_int('widget-x')}, Y=${settings.get_int('widget-y')}`,
        });
        settings.connect('changed', (_s, key) => {
            if (key === 'widget-x' || key === 'widget-y') {
                resetRow.set_subtitle(
                    `Current: X=${settings.get_int('widget-x')}, Y=${settings.get_int('widget-y')}`
                );
            }
        });
        const resetBtn = new Gtk.Button({
            label: 'Reset to Top-Left',
            valign: Gtk.Align.CENTER,
        });
        resetBtn.connect('clicked', () => {
            settings.set_int('widget-x', 24);
            settings.set_int('widget-y', 52);
        });
        resetRow.add_suffix(resetBtn);
        layoutGroup.add(resetRow);
        page.add(layoutGroup);

        // --- Calendar Appearance ---
        const calGroup = new Adw.PreferencesGroup({
            title: 'Calendar Style',
        });

        calGroup.add(this._comboRow(
            settings,
            'calendar-theme',
            'Card Theme',
            null,
            CALENDAR_THEMES
        ));

        const blurStyleRow = this._comboRow(
            settings, 'blur-style', 'Blur Style',
            'Choose blur effect type when Card Theme is Translucent Glass.',
            BLUR_STYLES
        );
        const blurRow = this._scaleRow(
            settings, 'glass-blur-radius', 'Glass Blur Intensity (px)',
            'Adjust background blur strength when Card Theme is Translucent Glass.',
            0, 64, 2, [0, 16, 28, 44, 60]
        );
        const glassOpacityRow = this._scaleRow(
            settings, 'glass-opacity', 'Glass Tint Opacity (%)',
            null, 5, 85, 2, [15, 24, 40, 60]
        );
        const glassBrightRow = this._scaleRow(
            settings, 'glass-blur-brightness', 'Glass Brightness (%)',
            null, 40, 100, 2, [60, 80, 92, 100]
        );
        const syncGlassControls = () => {
            const isGlass = settings.get_string('calendar-theme') === 'glass';
            blurStyleRow.set_sensitive(isGlass);
            blurRow.set_sensitive(isGlass);
            glassOpacityRow.set_sensitive(isGlass);
            glassBrightRow.set_sensitive(isGlass);
        };
        syncGlassControls();
        settings.connect('changed::calendar-theme', syncGlassControls);
        calGroup.add(blurStyleRow);
        calGroup.add(blurRow);
        calGroup.add(glassOpacityRow);
        calGroup.add(glassBrightRow);

        calGroup.add(this._comboRow(
            settings,
            'week-start',
            'Week Starts On',
            null,
            WEEK_STARTS
        ));

        const accentRow = new Adw.ActionRow({
            title: 'Accent Color',
            subtitle: settings.get_string('accent-color'),
        });
        const btnBox = new Gtk.Box({spacing: 6, valign: Gtk.Align.CENTER});
        for (const preset of ACCENT_PRESETS) {
            const b = new Gtk.Button({
                label: preset.label,
                valign: Gtk.Align.CENTER,
            });
            b.connect('clicked', () => {
                settings.set_string('accent-color', preset.hex);
                accentRow.set_subtitle(preset.hex);
            });
            btnBox.append(b);
        }
        accentRow.add_suffix(btnBox);
        settings.connect('changed::accent-color', () => {
            accentRow.set_subtitle(settings.get_string('accent-color'));
        });
        calGroup.add(accentRow);

        page.add(calGroup);

        // --- Border Management ---
        const borderGroup = new Adw.PreferencesGroup({
            title: 'Border Management',
            description: 'Customize card outline thickness, color, and opacity.',
        });
        borderGroup.add(this._switchRow(
            settings, 'border-enabled', 'Show Border', 'Draw an outline border around desktop cards.'
        ));
        const borderWidthRow = this._scaleRow(
            settings, 'border-width', 'Border Thickness (px)', null, 0, 6, 1, [0, 1, 2, 4, 6]
        );
        const borderOpacityRow = this._scaleRow(
            settings, 'border-opacity', 'Border Opacity (%)', null, 0, 100, 5, [0, 25, 50, 75, 100]
        );
        const borderColorRow = this._colorRow(settings, 'border-color', 'Border Color');
        const syncBorderSens = () => {
            const on = settings.get_boolean('border-enabled');
            borderWidthRow.set_sensitive(on);
            borderOpacityRow.set_sensitive(on);
            borderColorRow.set_sensitive(on);
        };
        syncBorderSens();
        settings.connect('changed::border-enabled', syncBorderSens);
        borderGroup.add(borderWidthRow);
        borderGroup.add(borderOpacityRow);
        borderGroup.add(borderColorRow);
        page.add(borderGroup);

        // --- Shadow Management ---
        const shadowGroup = new Adw.PreferencesGroup({
            title: 'Shadow Management',
            description: 'Configure outside drop shadow or inner shadow for cards.',
        });
        shadowGroup.add(this._comboRow(settings, 'shadow-mode', 'Shadow Type', null, SHADOW_MODES));
        const shadowIntensityRow = this._scaleRow(
            settings, 'shadow-intensity', 'Shadow Intensity (%)', null, 0, 100, 5, [10, 35, 60, 85]
        );
        const shadowBlurRow = this._scaleRow(
            settings, 'shadow-blur', 'Shadow Blur Spread (px)', null, 0, 48, 2, [0, 12, 24, 36]
        );
        const shadowColorRow = this._colorRow(settings, 'shadow-color', 'Shadow Color');
        const syncShadowSens = () => {
            const active = settings.get_string('shadow-mode') !== 'none';
            shadowIntensityRow.set_sensitive(active);
            shadowBlurRow.set_sensitive(active);
            shadowColorRow.set_sensitive(active);
        };
        syncShadowSens();
        settings.connect('changed::shadow-mode', syncShadowSens);
        shadowGroup.add(shadowIntensityRow);
        shadowGroup.add(shadowBlurRow);
        shadowGroup.add(shadowColorRow);
        page.add(shadowGroup);

        // --- Reset ---
        const resetGroup = new Adw.PreferencesGroup({
            title: 'Reset',
        });
        const resetAllRow = new Adw.ActionRow({
            title: 'Reset All Settings to Default',
            subtitle: 'Restore every calendar, weather, border, shadow, and position setting.',
        });
        const resetAllBtn = new Gtk.Button({
            label: 'Reset to Default',
            css_classes: ['destructive-action'],
            valign: Gtk.Align.CENTER,
        });
        resetAllBtn.connect('clicked', () => this._confirmResetAll(window, settings));
        resetAllRow.add_suffix(resetAllBtn);
        resetGroup.add(resetAllRow);
        page.add(resetGroup);

        return page;
    }

    _buildWeatherPage(settings) {
        const page = new Adw.PreferencesPage({
            title: 'Weather',
            icon_name: 'weather-clear-symbolic',
        });

        const weatherGroup = new Adw.PreferencesGroup({
            title: 'Weather & Temperature',
            description: 'Powered by Open-Meteo (no API key required).',
        });

        weatherGroup.add(this._switchRow(
            settings,
            'weather-auto-location',
            'Auto-Detect Location',
            'Automatically detect your city via IP geolocation.'
        ));
        weatherGroup.add(this._comboRow(
            settings,
            'temperature-unit',
            'Temperature Unit',
            null,
            TEMP_UNITS
        ));
        weatherGroup.add(this._switchRow(
            settings,
            'weather-dynamic-background',
            'Dynamic Sky Gradient',
            'Change card gradient based on weather condition and day/night.'
        ));
        weatherGroup.add(this._scaleRow(
            settings,
            'refresh-interval-minutes',
            'Refresh Interval (minutes)',
            null,
            5,
            120,
            5,
            [15, 30, 60, 90]
        ));
        page.add(weatherGroup);

        // --- Manual City Search ---
        const cityGroup = new Adw.PreferencesGroup({
            title: 'Manual City Selection',
            description: `Active manual city: ${settings.get_string('weather-city')} (${settings.get_double('weather-lat').toFixed(2)}, ${settings.get_double('weather-lon').toFixed(2)})`,
        });

        const syncCitySensitivity = () => {
            cityGroup.set_sensitive(!settings.get_boolean('weather-auto-location'));
        };
        syncCitySensitivity();
        settings.connect('changed::weather-auto-location', syncCitySensitivity);
        settings.connect('changed::weather-city', () => {
            cityGroup.set_description(
                `Active manual city: ${settings.get_string('weather-city')} (${settings.get_double('weather-lat').toFixed(2)}, ${settings.get_double('weather-lon').toFixed(2)})`
            );
        });

        const searchEntry = new Adw.EntryRow({
            title: 'Search City (e.g. Tokyo, Jakarta, Bandung, London)',
        });
        const searchRow = new Adw.ActionRow({title: 'Find City'});
        const searchBtn = new Gtk.Button({
            label: 'Search',
            css_classes: ['suggested-action'],
            valign: Gtk.Align.CENTER,
        });
        searchRow.add_suffix(searchBtn);
        cityGroup.add(searchEntry);
        cityGroup.add(searchRow);
        page.add(cityGroup);

        const resultsGroup = new Adw.PreferencesGroup({title: 'Search Results'});
        const resultRows = [];
        let cancellable = null;

        const clearResults = () => {
            for (const r of resultRows)
                resultsGroup.remove(r);
            resultRows.length = 0;
        };

        const runSearch = async () => {
            const q = searchEntry.get_text().trim();
            if (!q)
                return;
            cancellable?.cancel();
            cancellable = new Gio.Cancellable();
            searchBtn.set_sensitive(false);
            clearResults();

            try {
                const cities = await searchCities(q, cancellable);
                if (cities.length === 0) {
                    const empty = new Adw.ActionRow({title: 'No matching cities found'});
                    resultsGroup.add(empty);
                    resultRows.push(empty);
                } else {
                    for (const c of cities) {
                        const sub = [c.admin1, c.country].filter(Boolean).join(', ');
                        const row = new Adw.ActionRow({
                            title: c.name,
                            subtitle: `${sub} (${c.latitude.toFixed(2)}, ${c.longitude.toFixed(2)})`,
                        });
                        const pickBtn = new Gtk.Button({
                            label: 'Select',
                            valign: Gtk.Align.CENTER,
                        });
                        pickBtn.connect('clicked', () => {
                            settings.set_boolean('weather-auto-location', false);
                            settings.set_string('weather-city', c.name);
                            settings.set_double('weather-lat', c.latitude);
                            settings.set_double('weather-lon', c.longitude);
                        });
                        row.add_suffix(pickBtn);
                        resultsGroup.add(row);
                        resultRows.push(row);
                    }
                }
            } catch (_e) {
                const errRow = new Adw.ActionRow({
                    title: 'City lookup failed',
                    subtitle: 'Check your internet connection and try again.',
                });
                resultsGroup.add(errRow);
                resultRows.push(errRow);
            } finally {
                searchBtn.set_sensitive(true);
            }
        };

        searchBtn.connect('clicked', () => {
            runSearch();
        });
        searchEntry.connect('entry-activated', () => {
            runSearch();
        });

        page.add(resultsGroup);
        return page;
    }

    _comboRow(settings, key, title, subtitle, options) {
        const row = new Adw.ComboRow({
            title,
            model: new Gtk.StringList({strings: options.map(o => o.label)}),
        });
        if (subtitle)
            row.set_subtitle(subtitle);

        const syncFromSettings = () => {
            const nick = settings.get_string(key);
            const idx = options.findIndex(o => o.nick === nick);
            if (idx >= 0 && row.get_selected() !== idx)
                row.set_selected(idx);
        };
        syncFromSettings();
        settings.connect(`changed::${key}`, syncFromSettings);

        row.connect('notify::selected', () => {
            const entry = options[row.get_selected()];
            if (entry && settings.get_string(key) !== entry.nick)
                settings.set_string(key, entry.nick);
        });
        return row;
    }

    _colorRow(settings, key, title) {
        const row = new Adw.ActionRow({
            title,
            subtitle: settings.get_string(key),
        });
        const dialog = new Gtk.ColorDialog({with_alpha: false});
        const btn = new Gtk.ColorDialogButton({
            dialog,
            valign: Gtk.Align.CENTER,
        });

        const syncColorBtn = () => {
            const hex = settings.get_string(key) || '#ffffff';
            row.set_subtitle(hex);
            const rgba = new Gdk.RGBA();
            if (rgba.parse(hex))
                btn.set_rgba(rgba);
        };
        syncColorBtn();
        settings.connect(`changed::${key}`, syncColorBtn);

        btn.connect('notify::rgba', () => {
            const c = btn.get_rgba();
            const toHex = v => Math.max(0, Math.min(255, Math.round(v * 255)))
                .toString(16)
                .padStart(2, '0');
            const hex = `#${toHex(c.red)}${toHex(c.green)}${toHex(c.blue)}`;
            if (settings.get_string(key).toLowerCase() !== hex.toLowerCase())
                settings.set_string(key, hex);
        });

        row.add_suffix(btn);
        return row;
    }

    _confirmResetAll(window, settings) {
        const resetKeys = () => {
            for (const key of settings.settings_schema.list_keys())
                settings.reset(key);
        };
        if (typeof Adw.MessageDialog === 'function') {
            const dlg = new Adw.MessageDialog({
                transient_for: window,
                heading: 'Reset All Settings?',
                body: 'All Desktop Calendar & Weather options will be restored to their defaults.',
            });
            dlg.add_response('cancel', 'Cancel');
            dlg.add_response('reset', 'Reset');
            dlg.set_response_appearance('reset', Adw.ResponseAppearance.DESTRUCTIVE);
            dlg.connect('response', (_d, resp) => {
                if (resp === 'reset')
                    resetKeys();
            });
            dlg.present();
        } else {
            resetKeys();
        }
    }

    _scaleRow(settings, key, title, subtitle, min, max, step, marks = []) {
        const row = new Adw.ActionRow({title});
        if (subtitle)
            row.set_subtitle(subtitle);

        const scale = new Gtk.Scale({
            orientation: Gtk.Orientation.HORIZONTAL,
            adjustment: new Gtk.Adjustment({
                lower: min,
                upper: max,
                step_increment: step,
                page_increment: step * 2,
                value: settings.get_int(key),
            }),
            draw_value: true,
            digits: 0,
            value_pos: Gtk.PositionType.TOP,
            hexpand: true,
            width_request: 220,
        });
        for (const mark of marks)
            scale.add_mark(mark, Gtk.PositionType.BOTTOM, null);

        scale.connect('value-changed', () => {
            const val = Math.round(scale.get_value());
            if (settings.get_int(key) !== val)
                settings.set_int(key, val);
        });
        settings.connect(`changed::${key}`, () => {
            const val = settings.get_int(key);
            if (Math.round(scale.get_value()) !== val)
                scale.set_value(val);
        });

        row.add_suffix(scale);
        return row;
    }

    _switchRow(settings, key, title, subtitle) {
        const row = new Adw.SwitchRow({title, subtitle});
        settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
        return row;
    }
}
