export type Point = {
  readonly x: number;
  readonly y: number;
};

export type Rect = {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

// A lattice node — integer grid coordinates, not pixels.
export type Node = {
  readonly i: number;
  readonly j: number;
};
