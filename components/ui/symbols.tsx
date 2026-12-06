import type { CSSProperties, ReactElement } from 'react';
import glyphMap from '../../assets/fonts/material-symbols.json';
import type { IconName } from './Icon';

type SymbolProps = { size?: number; className?: string; style?: CSSProperties };
export type SymbolIcon = (props: SymbolProps) => ReactElement;

/** DOM icon for web-only components; colour follows `currentColor` like text. */
function symbol(name: IconName): SymbolIcon {
  return function Symbol({ size = 20, className, style }: SymbolProps) {
    return (
      <span
        aria-hidden
        className={className}
        style={{ fontFamily: 'MaterialSymbolsRounded', fontSize: size, lineHeight: 1, width: size, height: size, display: 'inline-block', ...style }}
      >
        {String.fromCodePoint(glyphMap[name])}
      </span>
    );
  };
}

export const Alarm = symbol('alarm');
export const AlertCircle = symbol('error');
export const AlertTriangle = symbol('warning');
export const ArrowDown = symbol('arrow_downward');
export const ArrowLeft = symbol('arrow_back');
export const ArrowUp = symbol('arrow_upward');
export const Bell = symbol('notifications');
export const Calendar = symbol('calendar_today');
export const CalendarCheck = symbol('event_available');
export const CheckCircle = symbol('check_circle');
export const CheckSquare = symbol('check_box');
export const ChevronDown = symbol('expand_more');
export const ChevronsLeft = symbol('keyboard_double_arrow_left');
export const Checklist = symbol('checklist');
export const Cloud = symbol('cloud');
export const Database = symbol('database');
export const HelpCircle = symbol('help');
export const Info = symbol('info');
export const Key = symbol('key');
export const Lock = symbol('lock');
export const LogOut = symbol('logout');
export const Mail = symbol('mail');
export const Menu = symbol('menu');
export const MessageSquare = symbol('chat_bubble');
export const Moon = symbol('dark_mode');
export const Paperclip = symbol('attach_file');
export const Plus = symbol('add');
export const RefreshCw = symbol('refresh');
export const Settings = symbol('settings');
export const Shield = symbol('shield');
export const Square = symbol('stop.fill');
export const Sun = symbol('light_mode');
export const X = symbol('close');
