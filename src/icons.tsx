const paths = {
  search: "M14 14l-3.5-3.5m1.4-3.6a5 5 0 1 1-10 0 5 5 0 0 1 10 0Z",
  copy: "M5 4V2.5h8.5V11H12M2.5 5h8.5v8.5H2.5z",
  sun: "M8 1v2m0 10v2M1 8h2m10 0h2M3 3l1.4 1.4m7.2 7.2L13 13m0-10-1.4 1.4m-7.2 7.2L3 13m8-5a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
  moon: "M13.8 10A6 6 0 0 1 6 2.2 6 6 0 1 0 13.8 10Z",
  refresh: "M14 3v4h-4m3.4-.3a5.5 5.5 0 1 0 .1 2.9",
  check: "m3 8 3.3 3.3L13 4.6",
  error: "M8 4.5v4m0 2.8h.01M14 8A6 6 0 1 1 2 8a6 6 0 0 1 12 0Z",
};

export function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg class="action-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  );
}
