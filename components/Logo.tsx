export function BrandMark() {
  return (
    <span className="inline-flex items-center gap-2 md:gap-2.5">
      <img
        src="/jotaro-hat-mark.png"
        alt=""
        className="h-[clamp(1.4rem,7.4vw,2rem)] w-auto select-none sm:h-11 md:h-[3.35rem]"
        draggable={false}
      />
      <img
        src="/jotaro-diu-mark.png"
        alt=""
        className="h-[clamp(1.4rem,7.4vw,2rem)] w-auto select-none sm:h-11 md:h-[3.35rem]"
        draggable={false}
      />
      <span className="display text-[clamp(1.1rem,5.6vw,1.7rem)] font-black leading-none tracking-[0.12em] sm:text-4xl md:text-5xl">BUDDY</span>
    </span>
  );
}
