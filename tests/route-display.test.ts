import { describe, expect, it } from 'vitest';
import { BANNAN_STATIONS, StationJourney } from '../src/game/Stations';
import {
  BANNAN_TRANSFERS,
  doorSideForStation,
  routeDisplayState,
} from '../src/game/RouteDisplay';

describe('route display phase 2', () => {
  it('maps transfers across all 23 stations with labels and colors', () => {
    expect(BANNAN_STATIONS).toHaveLength(23);
    const expected: Record<number, string[]> = {
      6: ['Y', 'TRA', 'THSR'],
      7: ['Y'],
      10: ['G'],
      11: ['R', 'A', 'TRA', 'THSR'],
      13: ['O'],
      14: ['BR'],
      21: ['TRA', 'THSR'],
      22: ['BR'],
    };
    BANNAN_STATIONS.forEach((_, index) => {
      const badges = BANNAN_TRANSFERS[index] ?? [];
      expect(badges.map((badge) => badge.code)).toEqual(expected[index] ?? []);
      badges.forEach((badge) => {
        expect(badge.label.length).toBeGreaterThan(0);
        expect(badge.color).toMatch(/^#[0-9a-f]{6}$/i);
      });
    });
  });

  it('models direction-dependent opening at 西門 and 府中', () => {
    expect(doorSideForStation(10, 1)).toBe('right');
    expect(doorSideForStation(10, -1)).toBe('left');
    expect(doorSideForStation(5, 1)).toBe('left');
    expect(doorSideForStation(5, -1)).toBe('right');
  });

  it('uses the inferred left-side opening for other stations', () => {
    for (let index = 0; index < BANNAN_STATIONS.length; index++) {
      if (index === 10 || index === 5) continue;
      expect(doorSideForStation(index, 1)).toBe('left');
      expect(doorSideForStation(index, -1)).toBe('left');
    }
  });

  it.each(['running', 'departing'] as const)('%s flashes the next station and its door side', (phase) => {
    const state = routeDisplayState({ stationIndex: 9, direction: 1, phase });
    expect(state).toMatchObject({
      currentIndex: 9, nextIndex: 10, displayDirection: 1,
      doorSide: 'right', flash: 'next',
      ledText: '下一站 西門・右側開門',
    });
  });

  it('retains the inbound direction while arriving at the eastern terminus', () => {
    const state = routeDisplayState({
      stationIndex: 22, direction: -1, phase: 'arriving',
      arrivalDirection: 1, arrivalDoorSide: 'left',
    });
    expect(state).toMatchObject({
      currentIndex: 22, nextIndex: null, displayDirection: 1,
      doorSide: 'left', flash: 'arriving',
      ledText: '本站 台北南港展覽館・左側開門',
    });
  });

  it('retains the inbound direction after arriveNext reverses at the western terminus', () => {
    const journey = new StationJourney();
    journey.stationIndex = 1;
    journey.direction = -1;
    const arrivalDirection = journey.direction;
    const arrivalDoorSide = doorSideForStation(journey.nextStationIndex, arrivalDirection);
    journey.arriveNext();
    const state = routeDisplayState({
      stationIndex: journey.stationIndex, direction: journey.direction,
      phase: 'arriving', arrivalDirection, arrivalDoorSide,
    });
    expect(journey.direction).toBe(1);
    expect(state.displayDirection).toBe(-1);
    expect(state.nextIndex).toBeNull();
  });

  it.each(['doorsOpening', 'dwelling'] as const)('%s keeps the arrival door side and does not flash', (phase) => {
    const state = routeDisplayState({
      stationIndex: 10, direction: -1, phase,
      arrivalDirection: 1, arrivalDoorSide: 'right',
    });
    expect(state).toMatchObject({
      currentIndex: 10, nextIndex: 9, displayDirection: -1,
      doorSide: 'right', flash: null,
    });
    expect(state.ledText).toBe(phase === 'dwelling' ? '本站 西門' : '本站 西門・右側開門');
  });

  it('shows the return journey next station while dwelling at a terminus', () => {
    const state = routeDisplayState({ stationIndex: 22, direction: -1, phase: 'dwelling', arrivalDirection: 1 });
    expect(state.nextIndex).toBe(21);
    expect(state.displayDirection).toBe(-1);
    expect(state.flash).toBeNull();
  });

  it('shows the closing warning while retaining the arrival door side', () => {
    const state = routeDisplayState({
      stationIndex: 5, direction: -1, phase: 'doorsClosing', arrivalDoorSide: 'right',
    });
    expect(state).toMatchObject({
      currentIndex: 5, nextIndex: 4, flash: 'door-warning',
      doorSide: 'right', ledText: '車門關閉中',
    });
  });

  it('switches to the next door side immediately on departure', () => {
    const state = routeDisplayState({
      stationIndex: 10, direction: 1, phase: 'departing',
      arrivalDirection: 1, arrivalDoorSide: 'right',
    });
    expect(state.doorSide).toBe('left');
    expect(state.nextIndex).toBe(11);
  });
});
