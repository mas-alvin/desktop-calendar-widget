import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';

import {buildBorderCss, buildShadowCss} from './styleUtils.js';

const MONTH_NAMES = [
    'JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE',
    'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER',
];

const WEEKDAYS_MONDAY = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const WEEKDAYS_SUNDAY = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

const THEME_STYLES = {
    light: {
        bg: 'rgba(255, 255, 255, 0.97)',
        fg: '#1c1c1e',
        muted: '#8e8e93',
        border: 'rgba(0, 0, 0, 0.06)',
        navHover: 'rgba(0, 0, 0, 0.07)',
    },
    dark: {
        bg: 'rgba(28, 28, 30, 0.95)',
        fg: '#f5f5f7',
        muted: '#8e8e93',
        border: 'rgba(255, 255, 255, 0.10)',
        navHover: 'rgba(255, 255, 255, 0.12)',
    },
    glass: {
        bg: 'rgba(255, 255, 255, 0.24)',
        fg: '#ffffff',
        muted: 'rgba(255, 255, 255, 0.70)',
        border: 'rgba(255, 255, 255, 0.30)',
        navHover: 'rgba(255, 255, 255, 0.18)',
        monthColor: '#ffffff',
    },
};

/**
 * macOS-inspired square monthly calendar desktop widget.
 */
export const CalendarCard = GObject.registerClass({
    GTypeName: 'DcwCalendarCard',
}, class CalendarCard extends St.BoxLayout {
    _init(settings) {
        super._init({
            vertical: true,
            reactive: true,
            style_class: 'dcw-card dcw-calendar-card',
        });

        this._settings = settings;
        const now = new Date();
        this._displayYear = now.getFullYear();
        this._displayMonth = now.getMonth();
        this._midnightTimerId = 0;

        // Header row: MONTH + subtle < > controls
        this._headerBox = new St.BoxLayout({style_class: 'dcw-cal-header'});
        this._monthBtn = new St.Button({
            reactive: true,
            x_expand: true,
            x_align: Clutter.ActorAlign.START,
            style_class: 'dcw-cal-month-btn',
        });
        this._monthLabel = new St.Label({
            text: '',
            y_align: Clutter.ActorAlign.CENTER,
            style_class: 'dcw-cal-month-label',
        });
        this._monthBtn.set_child(this._monthLabel);
        this._monthBtn.connect('clicked', () => {
            const d = new Date();
            this._displayYear = d.getFullYear();
            this._displayMonth = d.getMonth();
            this.render();
        });

        this._prevBtn = new St.Button({
            label: '‹',
            reactive: true,
            style_class: 'dcw-cal-nav-btn',
        });
        this._prevBtn.connect('clicked', () => this._shiftMonth(-1));

        this._nextBtn = new St.Button({
            label: '›',
            reactive: true,
            style_class: 'dcw-cal-nav-btn',
        });
        this._nextBtn.connect('clicked', () => this._shiftMonth(1));

        this._headerBox.add_child(this._monthBtn);
        this._headerBox.add_child(this._prevBtn);
        this._headerBox.add_child(this._nextBtn);
        this.add_child(this._headerBox);

        // 7-column uniform grid
        this._gridLayout = new Clutter.GridLayout({
            column_homogeneous: true,
            row_homogeneous: true,
            column_spacing: 1,
            row_spacing: 1,
        });
        this._grid = new St.Widget({
            layout_manager: this._gridLayout,
            x_expand: true,
            y_expand: true,
            style_class: 'dcw-cal-grid',
        });
        this.add_child(this._grid);

        this.render();
        this._scheduleMidnightRefresh();
    }

    _shiftMonth(delta) {
        let m = this._displayMonth + delta;
        let y = this._displayYear;
        if (m < 0) {
            m = 11;
            y--;
        } else if (m > 11) {
            m = 0;
            y++;
        }
        this._displayMonth = m;
        this._displayYear = y;
        this.render();
    }

    render() {
        const size = this._settings.get_int('card-size');
        const radius = this._settings.get_int('card-radius');
        const themeKey = this._settings.get_string('calendar-theme') || 'light';
        const palette = THEME_STYLES[themeKey] ?? THEME_STYLES.light;
        const glassOpacity = Math.max(0.05, Math.min(0.85, this._settings.get_int('glass-opacity') / 100));
        const bgColor = themeKey === 'glass'
            ? `rgba(255, 255, 255, ${glassOpacity.toFixed(2)})`
            : palette.bg;
        const accent = this._settings.get_string('accent-color') || '#ff3b30';
        const weekStart = this._settings.get_string('week-start') || 'monday';

        const pad = Math.max(10, Math.round(size * 0.082));
        const monthFontPx = Math.max(9, Math.round(size * 0.064));
        const dayFontPx = Math.max(9, Math.round(size * 0.061));
        const badgeSize = Math.max(16, Math.round((size - pad * 2) / 7.5));

        this.set_style(
            `width: ${size}px; height: ${size}px; border-radius: ${radius}px; padding: ${pad}px; ` +
            `background-color: ${bgColor}; color: ${palette.fg}; ` +
            `${buildBorderCss(this._settings)} ${buildShadowCss(this._settings)}`
        );

        const now = new Date();
        const isCurrentMonth =
            this._displayYear === now.getFullYear() &&
            this._displayMonth === now.getMonth();
        const monthText = isCurrentMonth
            ? MONTH_NAMES[this._displayMonth]
            : `${MONTH_NAMES[this._displayMonth]} ${this._displayYear}`;

        const monthColor = palette.monthColor ?? accent;
        this._monthLabel.text = monthText;
        this._monthLabel.set_style(
            `color: ${monthColor}; font-size: ${monthFontPx}px; font-weight: 800; letter-spacing: 0.4px; text-shadow: none;`
        );
        const navStyle = `color: ${palette.muted}; font-size: ${monthFontPx + 3}px; padding: 0 4px; border-radius: 6px;`;
        this._prevBtn.set_style(navStyle);
        this._nextBtn.set_style(navStyle);

        // Clear previous grid children
        this._grid.destroy_all_children();

        const headers = weekStart === 'sunday' ? WEEKDAYS_SUNDAY : WEEKDAYS_MONDAY;
        for (let col = 0; col < 7; col++) {
            const isWeekend = weekStart === 'sunday'
                ? (col === 0 || col === 6)
                : (col === 5 || col === 6);
            const hdr = new St.Label({
                text: headers[col],
                x_align: Clutter.ActorAlign.CENTER,
                y_align: Clutter.ActorAlign.CENTER,
                style: `font-size: ${dayFontPx}px; font-weight: 700; color: ${isWeekend ? palette.muted : palette.fg};`,
            });
            this._gridLayout.attach(hdr, col, 0, 1, 1);
        }

        const firstDayJs = new Date(this._displayYear, this._displayMonth, 1).getDay(); // 0=Sun..6=Sat
        const startOffset = weekStart === 'sunday'
            ? firstDayJs
            : (firstDayJs + 6) % 7;
        const daysInMonth = new Date(this._displayYear, this._displayMonth + 1, 0).getDate();
        const todayDate = now.getDate();

        let row = 1;
        let col = startOffset;
        for (let day = 1; day <= daysInMonth; day++) {
            const isToday = isCurrentMonth && day === todayDate;
            const isWeekend = weekStart === 'sunday'
                ? (col === 0 || col === 6)
                : (col === 5 || col === 6);

            const cell = new St.Bin({
                x_align: Clutter.ActorAlign.CENTER,
                y_align: Clutter.ActorAlign.CENTER,
            });

            if (isToday) {
                cell.set_style(
                    `width: ${badgeSize}px; height: ${badgeSize}px; border-radius: 999px; ` +
                    `background-color: ${accent};`
                );
            }

            const dayLabel = new St.Label({
                text: String(day),
                x_align: Clutter.ActorAlign.CENTER,
                y_align: Clutter.ActorAlign.CENTER,
                style: isToday
                    ? `font-size: ${dayFontPx}px; font-weight: 700; color: #ffffff;`
                    : `font-size: ${dayFontPx}px; font-weight: 600; color: ${isWeekend ? palette.muted : palette.fg};`,
            });
            cell.set_child(dayLabel);

            this._gridLayout.attach(cell, col, row, 1, 1);

            col++;
            if (col >= 7) {
                col = 0;
                row++;
            }
        }
    }

    _scheduleMidnightRefresh() {
        if (this._midnightTimerId) {
            GLib.source_remove(this._midnightTimerId);
            this._midnightTimerId = 0;
        }
        const now = new Date();
        const nextMidnight = new Date(
            now.getFullYear(),
            now.getMonth(),
            now.getDate() + 1,
            0, 0, 2
        );
        const seconds = Math.max(5, Math.ceil((nextMidnight.getTime() - now.getTime()) / 1000));
        this._midnightTimerId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, seconds, () => {
            this._midnightTimerId = 0;
            const d = new Date();
            this._displayYear = d.getFullYear();
            this._displayMonth = d.getMonth();
            this.render();
            this._scheduleMidnightRefresh();
            return GLib.SOURCE_REMOVE;
        });
    }

    destroy() {
        if (this._midnightTimerId) {
            GLib.source_remove(this._midnightTimerId);
            this._midnightTimerId = 0;
        }
        super.destroy();
    }
});
