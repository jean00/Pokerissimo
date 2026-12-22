import { create } from "zustand";
import type { TableConfig } from "@poker/engine";
import type { strategies } from "./adapters/bots.ts";

type Variant = TableConfig["variant"];
type Panel = "menu" | "settings" | "rules" | "log" | "leave" | null;
interface Preferences {
  volume: number;
  mute: boolean;
  effects: boolean;
  turnAlert: boolean;
  shortcuts: boolean;
  confirmAllIn: boolean;
  fourColor: boolean;
  reduced: boolean;
  back: "blue" | "green" | "black" | "gold";
}
interface UI {
  variant: Variant;
  config: TableConfig | null;
  panel: Panel;
  prefs: Preferences;
  policy: keyof typeof strategies | "mixed";
  deck: "full" | "stripped";
  select: (variant: Variant) => void;
  open: (config: TableConfig) => void;
  exit: () => void;
  show: (panel: Panel) => void;
  change: (patch: Partial<Preferences>) => void;
  chooseBot: (policy: UI["policy"]) => void;
  chooseDeck: (deck: UI["deck"]) => void;
}

export const useUI = create<UI>((set) => ({
  variant: "holdem",
  config: null,
  panel: null,
  policy: "mixed",
  deck: "stripped",
  prefs: {
    volume: 80,
    mute: false,
    effects: true,
    turnAlert: true,
    shortcuts: false,
    confirmAllIn: true,
    fourColor: false,
    reduced: false,
    back: "blue",
  },
  select: (variant) => set({ variant }),
  open: (config) => set({ config, variant: config.variant, panel: null }),
  exit: () => set({ config: null, panel: null }),
  show: (panel) => set({ panel }),
  change: (patch) => set((state) => ({ prefs: { ...state.prefs, ...patch } })),
  chooseBot: (policy) => set({ policy }),
  chooseDeck: (deck) => set({ deck }),
}));
