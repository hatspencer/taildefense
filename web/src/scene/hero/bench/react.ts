// REACT's bench scenes (build spec 3.7): being hit standing, hard and running; going down
// standing and running, lying downed, getting up; kneeling to search and to revive; held, thrown
// and stunned. Named react-*, so `--scene react-` plays them all. Owned by REACT.
import * as P from '../../../protocol';
import type { SceneTag } from '../types';
import { type NamedScene, type Set, phased, run } from './script';

const SHOTGUN = 1;
// Cut from one state into the next at every rate: measured at 30, 60 and 144 Hz. Measured, not
// failed (report): the gun holds under them clip past the limits today (RELOAD's, GUNS').
const TR: SceneTag[] = ['transition', 'report'];
const rest: Set = () => {};
const down: Set = (p) => { p.flags = P.PF_CONNECTED; };
// A blow landing at each of the times given (the host's hurt flag up for a tenth of a second);
// heavy: a creep's blow that slows (the host's `slow`, from the blow on) and takes 30 of 100
// health (what the page reads as heavy; the lab sets 100 every frame, so only the tests see it).
const hits = (at: number[], heavy = false): Set => (p, t) => {
  if (heavy) { p.maxHp = 100; p.hp = 100; }
  for (const a of at) {
    if (t >= a && t < a + 0.1) p.flags |= P.PF_HURT;
    if (heavy && t >= a && t < a + 2) p.slow = 2 - (t - a);
    if (heavy && t >= a) p.hp -= 30;
  }
};
const both = (...s: Set[]): Set => (p, t) => { for (const f of s) f(p, t); };

export const scenes: NamedScene[] = [
  phased('react-hit', 'react', { weapon: P.RIFLE }, TR, [{ name: 'hit', secs: 3, set: hits([0.5, 1.4, 1.6, 2.4]) }]),
  phased('react-hit-heavy', 'react', { weapon: P.RIFLE }, TR, [{ name: 'hit heavy', secs: 3, set: hits([0.5, 2.0], true) }]),
  phased('react-hit-run', 'react', { weapon: P.SMG }, TR, [{ name: 'hit running', secs: 3, set: both(run, hits([0.8, 1.6, 2.2])) }]),
  phased('react-down', 'react', { weapon: P.RIFLE }, TR, [
    { name: 'rest', secs: 0.5, set: rest }, { name: 'down', secs: 2.5, set: down }]),
  phased('react-down-run', 'react', { weapon: P.SMG }, TR, [
    { name: 'run', secs: 1, set: run }, { name: 'down', secs: 2.5, set: (p) => { down(p, 0); p.x = 16; } }]),
  phased('react-downed', 'react', { weapon: P.RIFLE }, TR, [{ name: 'downed', secs: 8, set: down }]),
  phased('react-getup', 'react', { weapon: P.RIFLE }, TR, [
    { name: 'down', secs: 2, set: down }, { name: 'up', secs: 1.2, set: rest }, { name: 'stand', secs: 0.8, set: rest }]),
  phased('react-getup-run', 'react', { weapon: P.RIFLE }, TR, [
    { name: 'down', secs: 2, set: down }, { name: 'up', secs: 0.35, set: rest }, { name: 'run off', secs: 1.5, set: (p, t) => { p.flags |= P.PF_MOVING; p.x = 10 + t * 6; } }]),
  phased('react-loot', 'react', { weapon: P.SMG }, TR, [
    { name: 'rest', secs: 0.5, set: rest }, { name: 'loot', secs: 3.5, set: (p, t) => { p.order = P.Order.Loot; p.channel = 0.05 + t / 4; } }, { name: 'rest', secs: 1, set: rest }]),
  phased('react-revive', 'react', { weapon: P.RIFLE }, TR, [
    { name: 'rest', secs: 0.5, set: rest }, { name: 'revive', secs: 3.5, set: (p, t) => { p.order = P.Order.Revive; p.channel = 0.05 + t / 4; } }, { name: 'rest', secs: 1, set: rest }]),
  phased('react-held', 'react', { weapon: SHOTGUN }, TR, [
    { name: 'rest', secs: 0.3, set: rest }, { name: 'held', secs: 1.7, set: (p) => { p.held = true; p.stunned = true; } }, { name: 'rest', secs: 1, set: rest }]),
  phased('react-thrown', 'react', { weapon: SHOTGUN }, TR, [
    { name: 'held', secs: 0.6, set: (p) => { p.held = true; p.stunned = true; } },
    { name: 'thrown', secs: P.THROW_FLIGHT, set: (p, t) => { p.airborne = true; p.stunned = true; p.x = 10 - t / P.THROW_FLIGHT * 3; } },
    { name: 'stunned', secs: 1.2, set: (p) => { p.stunned = true; p.x = 7; } },
    { name: 'rest', secs: 0.8, set: (p) => { p.x = 7; } }]),
  phased('react-stunned', 'react', { weapon: P.RIFLE }, TR, [
    { name: 'rest', secs: 0.3, set: rest }, { name: 'stunned', secs: 2.7, set: (p) => { p.stunned = true; } }, { name: 'rest', secs: 1, set: rest }]),
];
