import { BANNAN_STATIONS, type JourneyPhase } from './Stations';

export type DoorSide = 'left' | 'right';

export interface TransferInfo {
  readonly code: string;
  readonly label: string;
  readonly color: string;
}

export const BANNAN_TRANSFERS: Readonly<Partial<Record<number, readonly TransferInfo[]>>> = {
  6: [
    { code: 'Y', label: '環狀線', color: '#ffdb00' },
    { code: 'TRA', label: '臺鐵', color: '#555b61' },
    { code: 'THSR', label: '高鐵', color: '#ed6b00' },
  ],
  7: [{ code: 'Y', label: '環狀線新埔民生站（站外轉乘）', color: '#ffdb00' }],
  10: [{ code: 'G', label: '松山新店線', color: '#008659' }],
  11: [
    { code: 'R', label: '淡水信義線', color: '#e3002c' },
    { code: 'A', label: '桃園機場捷運', color: '#8246af' },
    { code: 'TRA', label: '臺鐵', color: '#555b61' },
    { code: 'THSR', label: '高鐵', color: '#ed6b00' },
  ],
  13: [{ code: 'O', label: '中和新蘆線', color: '#f8b61c' }],
  14: [{ code: 'BR', label: '文湖線', color: '#9e652e' }],
  21: [
    { code: 'TRA', label: '臺鐵', color: '#555b61' },
    { code: 'THSR', label: '高鐵', color: '#ed6b00' },
  ],
  22: [{ code: 'BR', label: '文湖線', color: '#9e652e' }],
};

/**
 * Left/right is relative to travel, not the cutaway carriage geometry.
 * Except for 西門 and 府中, left-side opening is inferred from platform
 * layouts; station-by-station observation is NOT VERIFIED.
 */
export function doorSideForStation(index: number, direction: 1 | -1): DoorSide {
  return (index === 10 && direction === 1) || (index === 5 && direction === -1) ? 'right' : 'left';
}

export interface RouteDisplayState {
  readonly phase: JourneyPhase;
  readonly currentIndex: number;
  readonly nextIndex: number | null;
  readonly displayDirection: 1 | -1;
  readonly doorSide: DoorSide;
  readonly flash: 'next' | 'arriving' | 'door-warning' | null;
  readonly ledText: string;
}

export interface RouteDisplayInput {
  stationIndex: number;
  direction: 1 | -1;
  phase: JourneyPhase;
  arrivalDirection?: 1 | -1;
  arrivalDoorSide?: DoorSide;
}

export function routeDisplayState({
  stationIndex,
  direction,
  phase,
  arrivalDirection,
  arrivalDoorSide,
}: RouteDisplayInput): RouteDisplayState {
  const travelling = phase === 'running' || phase === 'departing';
  const arriving = phase === 'arriving';
  const next = stationIndex + direction;
  const nextIndex = arriving || next < 0 || next >= BANNAN_STATIONS.length ? null : next;
  const displayDirection = arriving ? arrivalDirection ?? direction : direction;
  // Only termini reverse direction during arrival.
  const inboundDirection = arrivalDirection
    ?? (stationIndex === 0 || stationIndex === BANNAN_STATIONS.length - 1 ? (direction === 1 ? -1 : 1) : direction);
  const doorSide = travelling
    ? doorSideForStation(nextIndex ?? stationIndex, direction)
    : arrivalDoorSide ?? doorSideForStation(stationIndex, arriving ? displayDirection : inboundDirection);
  const flash = travelling ? 'next' : arriving ? 'arriving' : phase === 'doorsClosing' ? 'door-warning' : null;
  const sideText = doorSide === 'left' ? '左側開門' : '右側開門';
  const name = BANNAN_STATIONS[travelling ? nextIndex ?? stationIndex : stationIndex].name;
  const ledText = phase === 'doorsClosing'
    ? '車門關閉中'
    : phase === 'dwelling'
      ? `本站 ${name}`
      : `${travelling ? '下一站' : '本站'} ${name}・${sideText}`;
  return {
    phase,
    currentIndex: stationIndex,
    nextIndex,
    displayDirection,
    doorSide,
    flash,
    ledText,
  };
}
