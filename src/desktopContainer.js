import Clutter from 'gi://Clutter';
import Meta from 'gi://Meta';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {createRoundedBlurLayer} from './blurEffect.js';
import {CalendarCard} from './calendarWidget.js';
import {WeatherCard} from './weatherWidget.js';

/**
 * Manages the desktop-layer container holding CalendarCard and WeatherCard,
 * Z-order placement above DESKTOP windows (e.g. DING) and below app windows,
 * and drag-to-reposition persistence.
 */
export class DesktopWidgetContainer {
    /**
     * @param {{
     *   settings: import('gi://Gio').Settings,
     *   weatherService: import('./weatherService.js').WeatherService,
     * }} deps
     */
    constructor(deps) {
        this._settings = deps.settings;
        this._weatherService = deps.weatherService;

        this._container = new St.BoxLayout({
            reactive: true,
            style_class: 'dcw-container',
        });

        this._calendarSlot = new St.Widget({
            layout_manager: new Clutter.BinLayout(),
        });
        this._calBlur = createRoundedBlurLayer(
            this._settings.get_int('card-radius'),
            this._settings.get_int('glass-blur-radius'),
            this._settings.get_int('glass-blur-brightness') / 100,
            this._settings.get_string('blur-style')
        );
        this._calendar = new CalendarCard(this._settings);
        this._calendarSlot.add_child(this._calBlur.actor);
        this._calendarSlot.add_child(this._calendar);

        this._weather = new WeatherCard(this._settings, this._weatherService);

        this._container.add_child(this._calendarSlot);
        this._container.add_child(this._weather);

        global.window_group.add_child(this._container);

        this._dragState = null;
        this._stageCaptureId = 0;

        this._connectSignals();
        this._syncVisibilityAndGap();
        this._syncPosition();
        this._restack();
    }

    _connectSignals() {
        this._settings.connectObject('changed', (_s, key) => {
            if (key === 'show-calendar' || key === 'show-weather' || key === 'widget-gap') {
                this._syncVisibilityAndGap();
                this._syncPosition();
            } else if (key === 'widget-x' || key === 'widget-y') {
                if (!this._dragState?.active)
                    this._syncPosition();
            } else if (key === 'card-size' || key === 'card-radius') {
                this._calendar.render();
                this._calBlur.setCornerRadius(this._settings.get_int('card-radius'));
                this._weather.applyLayoutStyle();
                this._syncPosition();
            } else if (
                key === 'calendar-theme' ||
                key === 'blur-style' ||
                key === 'week-start' ||
                key === 'accent-color' ||
                key === 'glass-opacity' ||
                key === 'glass-blur-radius' ||
                key === 'glass-blur-brightness'
            ) {
                this._calendar.render();
                this._syncCalendarBlur();
            } else if (
                key === 'border-enabled' ||
                key === 'border-width' ||
                key === 'border-color' ||
                key === 'border-opacity' ||
                key === 'shadow-mode' ||
                key === 'shadow-intensity' ||
                key === 'shadow-blur' ||
                key === 'shadow-color'
            ) {
                this._calendar.render();
                this._weather.applyLayoutStyle();
            } else if (key === 'weather-dynamic-background') {
                this._weather.applyLayoutStyle();
            } else if (key === 'refresh-interval-minutes') {
                this._weather.restartTimer();
            } else if (
                key === 'weather-auto-location' ||
                key === 'weather-city' ||
                key === 'weather-lat' ||
                key === 'weather-lon' ||
                key === 'temperature-unit'
            ) {
                this._weather.refresh(key === 'weather-auto-location');
            }
        }, this);

        global.display.connectObject('restacked', () => this._restack(), this);
        global.window_manager.connectObject(
            'map', () => this._restack(),
            'switch-workspace', () => this._restack(),
            this
        );
        global.workspace_manager.connectObject('active-workspace-changed', () => this._restack(), this);
        Main.layoutManager.connectObject('monitors-changed', () => this._syncPosition(), this);

        Main.overview.connectObject(
            'showing', () => {
                if (this._container)
                    this._container.visible = false;
            },
            'hiding', () => {
                if (this._container) {
                    this._container.visible = true;
                    this._restack();
                }
            },
            this
        );

        this._container.connect('button-press-event', (_actor, event) => {
            if (event.get_button() !== 1 || this._settings.get_boolean('lock-position'))
                return Clutter.EVENT_PROPAGATE;
            const [startX, startY] = event.get_coords();
            this._startDragMonitor(startX, startY);
            return Clutter.EVENT_PROPAGATE;
        });
    }

    _startDragMonitor(startX, startY) {
        this._stopDragMonitor();
        const [origX, origY] = this._container.get_position();
        this._dragState = {
            startX,
            startY,
            origX,
            origY,
            active: false,
        };

        this._stageCaptureId = global.stage.connect('captured-event', (_stage, event) => {
            if (!this._dragState)
                return Clutter.EVENT_PROPAGATE;

            const type = event.type();
            if (type === Clutter.EventType.MOTION) {
                const [curX, curY] = event.get_coords();
                const dx = curX - this._dragState.startX;
                const dy = curY - this._dragState.startY;
                if (!this._dragState.active && Math.hypot(dx, dy) >= 6)
                    this._dragState.active = true;

                if (this._dragState.active) {
                    const clamped = this._clampCoords(
                        this._dragState.origX + dx,
                        this._dragState.origY + dy
                    );
                    this._container.set_position(clamped.x, clamped.y);
                    return Clutter.EVENT_STOP;
                }
            } else if (type === Clutter.EventType.BUTTON_RELEASE) {
                const wasActive = this._dragState.active;
                if (wasActive) {
                    const [finalX, finalY] = this._container.get_position();
                    this._settings.set_int('widget-x', Math.round(finalX));
                    this._settings.set_int('widget-y', Math.round(finalY));
                }
                this._stopDragMonitor();
                return wasActive ? Clutter.EVENT_STOP : Clutter.EVENT_PROPAGATE;
            }
            return Clutter.EVENT_PROPAGATE;
        });
    }

    _stopDragMonitor() {
        if (this._stageCaptureId) {
            global.stage.disconnect(this._stageCaptureId);
            this._stageCaptureId = 0;
        }
        this._dragState = null;
    }

    _syncCalendarBlur() {
        const isGlass = this._settings.get_string('calendar-theme') === 'glass';
        const blurRadius = this._settings.get_int('glass-blur-radius');
        const brightness = this._settings.get_int('glass-blur-brightness') / 100;
        const blurStyle = this._settings.get_string('blur-style') || 'gaussian';

        this._calBlur.actor.visible = isGlass && blurRadius > 0;
        this._calBlur.setCornerRadius(this._settings.get_int('card-radius'));
        this._calBlur.setBlurStyle(blurStyle);
        this._calBlur.setBlurRadius(blurRadius);
        this._calBlur.setBrightness(brightness);
    }

    _syncVisibilityAndGap() {
        this._calendarSlot.visible = this._settings.get_boolean('show-calendar');
        this._syncCalendarBlur();
        this._weather.visible = this._settings.get_boolean('show-weather');
        const gap = this._settings.get_int('widget-gap');
        this._container.set_style(`spacing: ${gap}px;`);
    }

    _clampCoords(x, y) {
        const monitorIdx = Main.layoutManager.primaryIndex;
        const workArea = Main.layoutManager.getWorkAreaForMonitor(monitorIdx);
        const size = this._settings.get_int('card-size');
        const gap = this._settings.get_int('widget-gap');
        const showCal = this._settings.get_boolean('show-calendar');
        const showWeather = this._settings.get_boolean('show-weather');
        const count = (showCal ? 1 : 0) + (showWeather ? 1 : 0);
        const totalW = count > 0 ? count * size + Math.max(0, count - 1) * gap : size;

        const minX = workArea.x;
        const maxX = Math.max(workArea.x, workArea.x + workArea.width - totalW);
        const minY = workArea.y;
        const maxY = Math.max(workArea.y, workArea.y + workArea.height - size);

        return {
            x: Math.max(minX, Math.min(maxX, Math.round(x))),
            y: Math.max(minY, Math.min(maxY, Math.round(y))),
        };
    }

    _syncPosition() {
        const x = this._settings.get_int('widget-x');
        const y = this._settings.get_int('widget-y');
        const clamped = this._clampCoords(x, y);
        this._container.set_position(clamped.x, clamped.y);
    }

    _restack() {
        if (!this._container || this._container.get_parent() !== global.window_group)
            return;

        // Place right above backgroundGroup and any DESKTOP window (e.g. Ubuntu DING),
        // keeping all regular application windows above our widgets.
        let anchor = Main.layoutManager._backgroundGroup ?? null;
        for (const actor of global.window_group.get_children()) {
            const metaWin = actor.meta_window;
            if (metaWin && metaWin.get_window_type() === Meta.WindowType.DESKTOP)
                anchor = actor;
        }

        if (anchor && anchor.get_parent() === global.window_group)
            global.window_group.set_child_above_sibling(this._container, anchor);
        else
            global.window_group.set_child_below_sibling(this._container, null);
    }

    destroy() {
        this._stopDragMonitor();
        this._settings.disconnectObject(this);
        global.display.disconnectObject(this);
        global.window_manager.disconnectObject(this);
        global.workspace_manager.disconnectObject(this);
        Main.layoutManager.disconnectObject(this);
        Main.overview.disconnectObject(this);

        this._calendar?.destroy();
        this._calendar = null;
        this._calBlur?.actor?.destroy();
        this._calBlur = null;
        this._calendarSlot?.destroy();
        this._calendarSlot = null;
        this._weather?.destroy();
        this._weather = null;

        this._container?.destroy();
        this._container = null;
    }
}
