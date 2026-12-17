import type { ReactNode } from "react";
import type { PageGuideContent as Guide } from "./content";

// Only the entry inventory ships with the header. The content records are checked
// against these keys, so a missing or extra entry is a type error.
const standard = [
  "A1", "A1-read", "A2", "A3", "A3-app-versions", "A4", "A5", "A6", "A7", "A8", "A9",
  "B0", "B1", "B3", "B4", "B5", "B6",
  "C1", "C1D", "C1S", "C1T", "C1ST", "C2", "C3", "C5", "C6", "C7", "C7D", "C7P",
  "D1", "D2", "D3", "D4", "D5", "D6", "D7", "D8",
  "E1", "E1H", "E2", "E3", "E4", "E5", "E6", "F1", "F2", "F3", "F4", "F5",
  "G1", "G2", "G3", "G4", "G7", "H1", "H2", "H3", "H4", "H5", "H7", "H8", "H9",
  "I1", "I2", "I3", "I4", "I5", "I6", "I9", "J1", "J2", "J3", "J4", "K1", "K2", "K3", "K4",
  "L1", "L2", "L3", "L4", "L5", "L6", "M1", "M1-no-group", "M1-export-mine", "M3", "M4", "M5", "M6", "M6-range",
] as const;
const long = ["H6"] as const;
export type StandardId = typeof standard[number];
export type LongId = typeof long[number];
const ids = new Set<string>([...standard, ...long]);
export const hasPageGuide = (id: string) => ids.has(id);

type Library = typeof import("./content");
export type PageGuideContent = Guide | ((library: Library) => Guide);
export type PageGuideExtra = ReactNode | ((library: Library) => ReactNode);

// Keep live permissions/filters as arguments, not cached rendered guide text.
export const getB0PageGuide = (...args: Parameters<Library["getB0PageGuide"]>) => (lib: Library) => lib.getB0PageGuide(...args);
export const getB6PageGuide = (...args: Parameters<Library["getB6PageGuide"]>) => (lib: Library) => lib.getB6PageGuide(...args);
export const getC1PageGuide = (...args: Parameters<Library["getC1PageGuide"]>) => (lib: Library) => lib.getC1PageGuide(...args);
export const getA8PageGuide = (...args: Parameters<Library["getA8PageGuide"]>) => (lib: Library) => lib.getA8PageGuide(...args);
export const getH2PageGuide = (...args: Parameters<Library["getH2PageGuide"]>) => (lib: Library) => lib.getH2PageGuide(...args);
export const getCustomerPhonePageGuide = (...args: Parameters<Library["getCustomerPhonePageGuide"]>) => (lib: Library) => lib.getCustomerPhonePageGuide(...args);
export const getCustomerFilterPageGuide = (...args: Parameters<Library["getCustomerFilterPageGuide"]>) => (lib: Library) => lib.getCustomerFilterPageGuide(...args);
