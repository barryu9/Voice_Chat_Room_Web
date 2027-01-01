import type { ReactElement } from 'react';
import { createPortal } from 'react-dom';

// Share the board's orientation with dialogs opened by the room controls.
export function inGameViewport(content:ReactElement) {
  const board = document.querySelector('.game-viewport');
  return board ? createPortal(content,board) : content;
}

// DOM hit-testing uses physical coordinates. Only convert geometry that we
// calculate ourselves (map cells, lenses, dragged cards and audio popovers).
export function gamePoint(element:Element, clientX:number, clientY:number) {
  const rect = element.getBoundingClientRect();
  if (window.matchMedia('(orientation: portrait)').matches) {
    return { x:clientY-rect.top, y:rect.right-clientX, width:rect.height, height:rect.width };
  }
  return { x:clientX-rect.left, y:clientY-rect.top, width:rect.width, height:rect.height };
}
