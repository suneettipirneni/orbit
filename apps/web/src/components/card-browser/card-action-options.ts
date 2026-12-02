export const flagOrder = [1, 2, 3, 4, 5, 6, 7, 0] as const;
export const queueActions = [
  [
    { action: "bury", label: "Bury until tomorrow" },
    { action: "unbury", label: "Unbury cards" },
  ],
  [
    { action: "suspend", label: "Suspend cards" },
    { action: "unsuspend", label: "Unsuspend cards" },
  ],
] as const;
