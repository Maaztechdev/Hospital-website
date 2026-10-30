import { bedRentAccrualDates } from "@modules/ipd/ipdBilling.utils";

describe("bedRentAccrualDates", () => {
  const cutoff = "12:00";

  it("charges one day when discharge is the same day before cut-off", () => {
    const dates = bedRentAccrualDates(
      new Date("2026-06-03T05:00:00.000Z"),
      new Date("2026-06-03T06:59:00.000Z"),
      cutoff,
    );

    expect(dates.map(({ dayIndex }) => dayIndex)).toEqual([1]);
  });

  it("does not charge the next day before the cut-off instant", () => {
    const dates = bedRentAccrualDates(
      new Date("2026-06-03T05:00:00.000Z"),
      new Date("2026-06-04T06:00:00.000Z"),
      cutoff,
    );

    expect(dates.map(({ dayIndex }) => dayIndex)).toEqual([1]);
  });

  it("adds a rent day after the cut-off instant", () => {
    const dates = bedRentAccrualDates(
      new Date("2026-06-03T05:00:00.000Z"),
      new Date("2026-06-04T08:00:00.000Z"),
      cutoff,
    );

    expect(dates.map(({ dayIndex }) => dayIndex)).toEqual([1, 2]);
  });

  it("includes a cut-off instant exactly at discharge", () => {
    const dates = bedRentAccrualDates(
      new Date("2026-06-03T05:00:00.000Z"),
      new Date("2026-06-04T07:00:00.000Z"),
      cutoff,
    );

    expect(dates.map(({ dayIndex }) => dayIndex)).toEqual([1, 2]);
  });

  it("counts five nights as five bed-rent days when discharge is before the sixth day's cut-off", () => {
    const dates = bedRentAccrualDates(
      new Date("2026-06-01T05:00:00.000Z"),
      new Date("2026-06-06T06:00:00.000Z"),
      cutoff,
    );

    expect(dates).toHaveLength(5);
    expect(dates.map(({ dayIndex }) => dayIndex)).toEqual([1, 2, 3, 4, 5]);
  });

  it("charges two days when admitted at 14:00 Day 1 and discharged at 13:00 Day 2 (crossing Day 2 12:00 cutoff)", () => {
    // 14:00 PKT (UTC+5) = 09:00 UTC
    // 13:00 PKT (UTC+5) = 08:00 UTC
    const dates = bedRentAccrualDates(
      new Date("2026-06-03T09:00:00.000Z"),
      new Date("2026-06-04T08:00:00.000Z"),
      cutoff,
    );

    expect(dates).toHaveLength(2);
    expect(dates.map(({ dayIndex }) => dayIndex)).toEqual([1, 2]);
  });
});

