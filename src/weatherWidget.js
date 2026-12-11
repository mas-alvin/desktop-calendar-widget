import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';

import {buildBorderCss, buildShadowCss} from './styleUtils.js';

const MOOD_GRADIENTS = {
    sunny: {start: '#2c7be5', end: '#63aef8'},
    cloudy: {start: '#4e6985', end: '#7d96b0'},
    rain: {start: '#355070', end: '#5c7a99'},
    storm: {start: '#25344d', end: '#455978'},
    snow: {start: '#5c83ad', end: '#8eb2d4'},
    night: {start: '#16223b', end: '#2b4470'},
};

/**
 * macOS-inspired square live Weather & Temperature desktop widget.
 */
export const WeatherCard = GObject.registerClass({
    GTypeName: 'DcwWeatherCard',
}, class WeatherCard extends St.BoxLayout {
    _init(settings, weatherService) {
        super._init({
            vertical: true,
            reactive: true,
            style_class: 'dcw-card dcw-weather-card',
        });

        this._settings = settings;
        this._weatherService = weatherService;
        this._refreshTimerId = 0;
        this._lastData = null;
        this._destroyed = false;

        // Top section: City + Temperature
        this._topBox = new St.BoxLayout({vertical: true});
        this._cityRow = new St.BoxLayout();

        this._cityLabel = new St.Label({
            text: settings.get_string('weather-city') || 'Jakarta',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
            style_class: 'dcw-weather-city',
        });

        this._refreshBtn = new St.Button({
            reactive: true,
            style_class: 'dcw-weather-refresh-btn',
            child: new St.Icon({
                icon_name: 'view-refresh-symbolic',
                icon_size: 13,
                style_class: 'dcw-weather-refresh-icon',
            }),
        });
        this._refreshBtn.connect('clicked', () => this.refresh(true));

        this._cityRow.add_child(this._cityLabel);
        this._cityRow.add_child(this._refreshBtn);

        this._tempLabel = new St.Label({
            text: '--°',
            style_class: 'dcw-weather-temp',
        });

        this._topBox.add_child(this._cityRow);
        this._topBox.add_child(this._tempLabel);

        // Bottom section: Weather icon + Condition + H/L
        this._bottomBox = new St.BoxLayout({
            vertical: true,
            y_expand: true,
            y_align: Clutter.ActorAlign.END,
            style_class: 'dcw-weather-bottom',
        });

        this._weatherIcon = new St.Icon({
            icon_name: 'weather-clear-symbolic',
            x_align: Clutter.ActorAlign.START,
            style_class: 'dcw-weather-icon',
        });

        this._conditionLabel = new St.Label({
            text: 'Loading…',
            style_class: 'dcw-weather-condition',
        });

        this._hlLabel = new St.Label({
            text: 'H:--° L:--°',
            style_class: 'dcw-weather-hl',
        });

        this._bottomBox.add_child(this._weatherIcon);
        this._bottomBox.add_child(this._conditionLabel);
        this._bottomBox.add_child(this._hlLabel);

        this.add_child(this._topBox);
        this.add_child(this._bottomBox);

        this.applyLayoutStyle();
        this.refresh(false);
        this.restartTimer();
    }

    applyLayoutStyle() {
        const size = this._settings.get_int('card-size');
        const radius = this._settings.get_int('card-radius');
        const pad = Math.max(12, Math.round(size * 0.088));

        const cityPx = Math.max(11, Math.round(size * 0.084));
        const tempPx = Math.max(28, Math.round(size * 0.255));
        const iconPx = Math.max(14, Math.round(size * 0.095));
        const metaPx = Math.max(10, Math.round(size * 0.068));

        const dynamicBg = this._settings.get_boolean('weather-dynamic-background');
        const mood = dynamicBg ? (this._lastData?.mood || 'sunny') : 'sunny';
        const grad = MOOD_GRADIENTS[mood] ?? MOOD_GRADIENTS.sunny;

        this.set_style(
            `width: ${size}px; height: ${size}px; border-radius: ${radius}px; padding: ${pad}px; ` +
            `background-gradient-direction: vertical; ` +
            `background-gradient-start: ${grad.start}; ` +
            `background-gradient-end: ${grad.end}; color: #ffffff; ` +
            `${buildBorderCss(this._settings)} ${buildShadowCss(this._settings)}`
        );

        this._cityLabel.set_style(`font-size: ${cityPx}px; font-weight: 600; color: #ffffff;`);
        this._tempLabel.set_style(`font-size: ${tempPx}px; font-weight: 300; color: #ffffff; margin-top: -2px;`);
        this._weatherIcon.icon_size = iconPx;
        this._conditionLabel.set_style(`font-size: ${metaPx}px; font-weight: 600; color: #ffffff; margin-top: 2px;`);
        this._hlLabel.set_style(`font-size: ${metaPx}px; font-weight: 500; color: rgba(255, 255, 255, 0.90);`);

        const isSunnyIcon = this._weatherIcon.icon_name === 'weather-clear-symbolic';
        this._weatherIcon.set_style(isSunnyIcon ? 'color: #ffd60a;' : 'color: #ffffff;');
    }

    async refresh(forceGeoRefresh = false) {
        if (this._destroyed)
            return;

        if (forceGeoRefresh)
            this._weatherService.invalidateGeoCache();

        if (!this._lastData)
            this._conditionLabel.text = 'Updating…';

        try {
            const data = await this._weatherService.fetchWeather(this._settings);
            if (this._destroyed)
                return;

            this._lastData = data;
            this._cityLabel.text = data.city;
            this._tempLabel.text = `${data.temp}°`;
            this._weatherIcon.icon_name = data.iconName;
            this._conditionLabel.text = data.condition;
            this._hlLabel.text = `H:${data.high}° L:${data.low}°`;
            this.applyLayoutStyle();
        } catch (_e) {
            if (this._destroyed)
                return;
            if (!this._lastData) {
                this._cityLabel.text = this._settings.get_string('weather-city') || 'Weather';
                this._conditionLabel.text = 'Offline';
                this._hlLabel.text = 'Tap refresh';
            }
        }
    }

    restartTimer() {
        if (this._refreshTimerId) {
            GLib.source_remove(this._refreshTimerId);
            this._refreshTimerId = 0;
        }
        const minutes = Math.max(5, this._settings.get_int('refresh-interval-minutes'));
        this._refreshTimerId = GLib.timeout_add_seconds(
            GLib.PRIORITY_DEFAULT,
            minutes * 60,
            () => {
                this.refresh(false);
                return GLib.SOURCE_CONTINUE;
            }
        );
    }

    destroy() {
        this._destroyed = true;
        if (this._refreshTimerId) {
            GLib.source_remove(this._refreshTimerId);
            this._refreshTimerId = 0;
        }
        super.destroy();
    }
});
