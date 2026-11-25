import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { IsoCameraController } from './IsoCameraController';
import { nearestQuarter, resolveRoomCamera, sideYaw, viewYawFor, withCamera } from '../../model/roomCamera';
import { createAmbience } from '../../model/ambience';
import { CAMERA } from '../../config/render';
import { billboardLean } from './billboardLean';

const settle = (c: IsoCameraController, s = 3) => {
  for (let i = 0; i < s * 60; i++) c.update(1 / 60);
};
const iso = (extra = {}) => resolveRoomCamera({ mode: 'iso', ...extra });

describe('isometric room camera', () => {
  it('sides are quarter turns, «north» is the game\'s own start', () => {
    expect(sideYaw('north')).toBeCloseTo(CAMERA.defaultYaw);
    expect(sideYaw('east')).toBeCloseTo(-Math.PI / 4);
    expect(nearestQuarter(0.9)).toBeCloseTo(Math.PI / 4);
    expect(nearestQuarter(-0.9)).toBeCloseTo(-Math.PI / 4);
  });

  it('a long lens from far off, at the room\'s tilt and side', () => {
    const camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, CAMERA.near, CAMERA.far);
    const c = new IsoCameraController(camera);
    c.setRoomCamera(iso({ side: 'south', tilt: 40 }), true);
    settle(c);
    expect(camera.fov).toBeLessThan(2);
    expect(camera.position.length()).toBeGreaterThan(200);
    expect(camera.near).toBeGreaterThan(50);
    expect(nearestQuarter(c.viewYaw)).toBeCloseTo(c.viewYaw);
    expect(Math.atan2(Math.sin(c.viewYaw - sideYaw('south')), Math.cos(c.viewYaw - sideYaw('south')))).toBeCloseTo(0);
    expect(camera.rotation.x).toBeCloseTo(-40 * (Math.PI / 180));
  });

  it('turns a quarter per press only if the room allows it; a drag settles on a side', () => {
    const c = new IsoCameraController(new THREE.PerspectiveCamera());
    c.setRoomCamera(iso(), true);
    c.turnQuarter(1);
    settle(c);
    expect(c.viewYaw).toBeCloseTo(sideYaw('north') + Math.PI / 2);
    c.beginDrag();
    c.drag(-100, 0, 1 / 60);
    c.endDrag();
    settle(c);
    expect(nearestQuarter(c.viewYaw)).toBeCloseTo(c.viewYaw);
    const before = c.viewYaw;
    c.setRoomCamera(iso({ turn: false }), false);
    c.turnQuarter(1);
    c.rotateBy(1);
    c.beginDrag();
    c.drag(-300, 0, 1 / 60);
    c.endDrag();
    settle(c);
    expect(c.viewYaw).toBeCloseTo(before);
  });

  it('back to the usual lens in the editor and in «обычная»', () => {
    const camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, CAMERA.near, CAMERA.far);
    const c = new IsoCameraController(camera);
    c.setRoomCamera(iso(), true);
    c.enterEditor({ x: 0, z: 0 });
    settle(c);
    expect(camera.fov).toBeCloseTo(CAMERA.fov);
    expect(camera.near).toBeCloseTo(CAMERA.near);
    c.exitEditor();
    settle(c);
    expect(camera.fov).toBeLessThan(2);
    c.setRoomCamera(resolveRoomCamera(undefined), false);
    settle(c);
    expect(camera.fov).toBeCloseTo(CAMERA.fov);
  });

  it('zoom stays within the room\'s limits; first person only if allowed', () => {
    const camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, CAMERA.near, CAMERA.far);
    const c = new IsoCameraController(camera);
    c.setRoomCamera(resolveRoomCamera({ mode: 'normal', zoom: { min: 1, max: 1 }, firstPerson: false }), true);
    for (let i = 0; i < 20; i++) c.zoom(-1);
    for (let i = 0; i < 5; i++) c.zoom(1);
    settle(c);
    expect(c.firstPerson).toBe(false);
    expect(camera.position.distanceTo(c.focus)).toBeCloseTo(CAMERA.defaultDistance, 0);
    c.setRoomCamera(resolveRoomCamera({ mode: 'normal', firstPerson: true }), false);
    for (let i = 0; i < 30; i++) c.zoom(-1);
    expect(c.firstPerson).toBe(true);
  });

  it('fixed, not following: stands where the author put it, the Матия walks off, the wheel narrows the lens', () => {
    const camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, CAMERA.near, CAMERA.far);
    const c = new IsoCameraController(camera);
    c.setRoomCamera(resolveRoomCamera({ mode: 'fixed', yaw: 90, pitch: 30, distance: 10, look: { x: 2, z: -1 }, fov: 50 }), true);
    settle(c);
    const at = camera.position.clone();
    expect(at.x).toBeCloseTo(2 + Math.cos(Math.PI / 6) * 10, 1);
    expect(at.z).toBeCloseTo(-1, 1);
    expect(camera.fov).toBeCloseTo(50, 0);
    c.setFollowTarget(5, 0, 5);
    c.jumpTo(5, 0, 5);
    c.beginDrag();
    c.drag(200, 50, 1 / 60);
    c.endDrag();
    c.faceToward(1, 0);
    settle(c);
    expect(camera.position.distanceTo(at)).toBeLessThan(0.01);
    c.zoom(-3);
    settle(c);
    expect(camera.position.distanceTo(at)).toBeLessThan(0.01);
    expect(camera.fov).toBeLessThan(50);
  });

  it('fixed, following: the same angle and distance from the Матия', () => {
    const camera = new THREE.PerspectiveCamera();
    const c = new IsoCameraController(camera);
    c.setRoomCamera(resolveRoomCamera({ mode: 'fixed', yaw: 0, pitch: 45, distance: 8, follow: true }), true);
    c.jumpTo(3, 0, 3);
    settle(c);
    expect(camera.position.x).toBeCloseTo(3, 1);
    expect(camera.position.z).toBeCloseTo(3 + 8 * Math.cos(Math.PI / 4), 1);
  });

  it('«Посмотреть» shows the room camera in the editor and gives the editor its own back', () => {
    const camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, CAMERA.near, CAMERA.far);
    const c = new IsoCameraController(camera);
    const fixed = resolveRoomCamera({ mode: 'fixed', yaw: 0, pitch: 20, distance: 5, look: { x: 0, z: 0 } });
    c.setRoomCamera(resolveRoomCamera(undefined), true);
    c.enterEditor({ x: 0, z: 0 });
    settle(c);
    const editorAt = camera.position.clone();
    c.setPreview(fixed);
    settle(c);
    expect(camera.position.z).toBeCloseTo(5 * Math.cos((20 * Math.PI) / 180), 1);
    c.pan(300, 0);
    settle(c);
    expect(camera.position.x).toBeCloseTo(0, 1);
    c.setPreview(null);
    settle(c);
    expect(camera.position.distanceTo(editorAt)).toBeLessThan(0.05);
    // The room's own camera is back: playing shows the usual one, not the previewed step's.
    c.exitEditor();
    settle(c);
    expect(camera.fov).toBeCloseTo(CAMERA.fov);
  });

  it('«сбоку» looks square at a wall nearly level, flat, and follows only left and right', () => {
    const camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, CAMERA.near, CAMERA.far);
    const c = new IsoCameraController(camera);
    c.roomCenter = { x: 0, z: 1 };
    c.setRoomCamera(resolveRoomCamera({ mode: 'side' }), true);
    c.jumpTo(2, 0, 4);
    settle(c);
    expect(c.viewYaw).toBeCloseTo(0);
    expect(camera.fov).toBeLessThan(2);
    expect(camera.rotation.x).toBeCloseTo(-10 * (Math.PI / 180));
    expect(c.focus.x).toBeCloseTo(2);
    expect(c.focus.z).toBeCloseTo(1);
    c.turnQuarter(1);
    settle(c);
    expect(c.viewYaw).toBeCloseTo(Math.PI / 2);
  });

  it('«сверху» looks down steeply at north-up, never straight down', () => {
    const camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, CAMERA.near, CAMERA.far);
    const c = new IsoCameraController(camera);
    c.setRoomCamera(resolveRoomCamera({ mode: 'top', tilt: 89 }), true);
    settle(c);
    expect(c.viewYaw).toBeCloseTo(0);
    expect(camera.rotation.x).toBeCloseTo(-85 * (Math.PI / 180));
    expect(resolveRoomCamera({ mode: 'top' }).tilt).toBe(75);
    expect(resolveRoomCamera({ mode: 'side', tilt: 50 }).tilt).toBe(30);
    expect(viewYawFor('top', 'east')).toBeCloseTo(-Math.PI / 2);
    // The pictures lie back to face the camera; anywhere else they stand.
    expect(billboardLean.value).toBeCloseTo(85 * (Math.PI / 180));
    c.setRoomCamera(resolveRoomCamera({ mode: 'side' }), false);
    settle(c);
    expect(billboardLean.value).toBe(0);
  });

  it('free: stays where the player slides it, «К Матии» brings it back', () => {
    const camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, CAMERA.near, CAMERA.far);
    const c = new IsoCameraController(camera);
    c.setRoomCamera(resolveRoomCamera({ mode: 'free' }), true);
    c.jumpTo(1, 0, 1);
    settle(c, 1);
    expect(c.canPan).toBe(true);
    c.setFollowTarget(4, 0, 4);
    settle(c, 1);
    expect(c.focus.x).toBeCloseTo(1);
    c.pan(-400, 0);
    settle(c, 1);
    expect(c.focus.distanceTo(new THREE.Vector3(1, CAMERA.focusHeight, 1))).toBeGreaterThan(1);
    c.toMatia(4, 0, 4);
    settle(c);
    expect(c.focus.x).toBeCloseTo(4, 1);
    expect(c.focus.z).toBeCloseTo(4, 1);
    c.setRoomCamera(resolveRoomCamera(undefined), false);
    expect(c.canPan).toBe(false);
  });

  it('a plain camera is not kept in the room', () => {
    expect(withCamera(createAmbience(), { mode: 'normal' }).camera).toBeUndefined();
    expect(withCamera(createAmbience(), { mode: 'normal', zoom: { min: 1, max: 1 } }).camera).toBeDefined();
    expect(withCamera(createAmbience(), { mode: 'iso' }).camera).toEqual({ mode: 'iso' });
  });
});
