import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {DesktopWidgetContainer} from './src/desktopContainer.js';
import {WeatherService} from './src/weatherService.js';

export default class DesktopCalendarWeatherExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._weatherService = new WeatherService();
        this._desktopContainer = new DesktopWidgetContainer({
            settings: this._settings,
            weatherService: this._weatherService,
        });
    }

    disable() {
        this._desktopContainer?.destroy();
        this._desktopContainer = null;

        this._weatherService?.destroy();
        this._weatherService = null;

        this._settings = null;
    }
}
