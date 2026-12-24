import { createContext } from 'react';
import type { Drawing } from '../protocol/drawing';

/** The drawings this device has, by id: widgets are only given ids. */
export const PicturesContext = createContext<Readonly<Record<string, Drawing>>>({});
