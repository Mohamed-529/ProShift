"use client";

export function ProofShiftLogo({
  size = 36,
  showWordmark = true,
  subtitle,
}: {
  size?: number;
  showWordmark?: boolean;
  subtitle?: string | undefined;
}) {
  return (
    <span className="inline-flex min-w-0 items-center gap-2.5">
      {/* Circular Geometric P + Checkmark Emblem (Porcelain Industrial Deep Petrol) */}
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        {/* Outer Circle */}
        <circle cx="32" cy="32" r="30" fill="#0F4C5C" />
        {/* White P silhouette with stem reaching bottom cutout */}
        <path
          d="M22 59V17H35.5C44.5 17 50 22.3 50 30.2C50 38.2 44.5 43.5 35.5 43.5H29.5V59H22Z"
          fill="#FFFFFF"
        />
        {/* Inner counter cutout in Deep Petrol */}
        <path
          d="M29.5 23.5V37H35.2C40.1 37 43 34.4 43 30.2C43 26.1 40.1 23.5 35.2 23.5H29.5Z"
          fill="#0F4C5C"
        />
        {/* Crisp diagonal break + white Checkmark inside the P bowl */}
        <path
          d="M31.2 30.2L35.2 34.1L46.5 22.8"
          stroke="#FFFFFF"
          strokeWidth="4.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>

      {showWordmark && (
        <span className="min-w-0 leading-none">
          <span className="inline-flex items-baseline text-[17px] font-bold tracking-tight text-[#11181C]">
            <span>Proof</span>
            <span className="relative ml-[0.5px] inline-block text-[#0F4C5C]">
              Shift
              {/* Signature-style curved flourish underline under "Shift" */}
              <svg
                viewBox="0 0 68 12"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                aria-hidden="true"
                className="pointer-events-none absolute -bottom-[6px] left-[-2px] h-[9px] w-[calc(100%+6px)] overflow-visible"
              >
                <path
                  d="M2 8.5C18 3.2 40 2.6 64 5.2C46 6.1 26 7.8 11 10.2"
                  stroke="#0F4C5C"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
          </span>
          {subtitle && (
            <span className="mt-1.5 block truncate text-[11px] font-normal text-surface-muted">
              {subtitle}
            </span>
          )}
        </span>
      )}
    </span>
  );
}
