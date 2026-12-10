import { EMPTY_DRAFT } from "../form/application";
import {
  firstIncompleteStep,
  isEditableStep,
  isStepComplete,
  parseStep,
  resolveStep,
  resolveView,
  stepStatus,
  type StepId,
} from "../form/steps";
import { COMPLETE, DETAILS_ONLY } from "./fixtures";

describe("parseStep", () => {
  it.each([
    ["details", "details"],
    ["income", "income"],
    ["review", "review"],
    ["2", undefined],
    ["Review", undefined],
    ["", undefined],
    [null, undefined],
    [undefined, undefined],
  ])("%j gives %j", (input, expected) => {
    expect(parseStep(input)).toBe(expected);
  });
});

describe("firstIncompleteStep and isStepComplete", () => {
  it("walks from details to income to review as fields become valid", () => {
    expect(firstIncompleteStep(EMPTY_DRAFT)).toBe("details");
    expect(firstIncompleteStep(DETAILS_ONLY)).toBe("income");
    expect(firstIncompleteStep(COMPLETE)).toBe("review");
  });

  it("does not count a filled but invalid field as complete", () => {
    const draft = { ...COMPLETE, email: "abc" };
    expect(isStepComplete("details", draft)).toBe(false);
    expect(firstIncompleteStep(draft)).toBe("details");
  });

  it("never treats review as complete before it is submitted", () => {
    expect(isStepComplete("review", COMPLETE)).toBe(false);
  });
});

describe("resolveStep (the skip guard)", () => {
  const cases: [string, string | null, typeof EMPTY_DRAFT, StepId][] = [
    ["no step in the URL", null, COMPLETE, "details"],
    ["an unknown step", "summary", COMPLETE, "details"],
    ["details with an empty draft", "details", EMPTY_DRAFT, "details"],
    ["income typed into the URL with an empty draft", "income", EMPTY_DRAFT, "details"],
    ["review typed into the URL with an empty draft", "review", EMPTY_DRAFT, "details"],
    ["income with valid details", "income", DETAILS_ONLY, "income"],
    ["review with valid details only", "review", DETAILS_ONLY, "income"],
    ["review with an invalid email", "review", { ...COMPLETE, email: "abc" }, "details"],
    ["review with everything valid", "review", COMPLETE, "review"],
    ["going back to details from a finished form", "details", COMPLETE, "details"],
    ["going back to income from a finished form", "income", COMPLETE, "income"],
  ];
  it.each(cases)("%s", (_name, requested, draft, expected) => {
    expect(resolveStep(requested, draft)).toBe(expected);
  });
});

describe("stepStatus", () => {
  it("marks current, done, open and locked steps", () => {
    expect(stepStatus("details", "details", EMPTY_DRAFT)).toBe("current");
    expect(stepStatus("income", "details", EMPTY_DRAFT)).toBe("locked");
    expect(stepStatus("review", "details", EMPTY_DRAFT)).toBe("locked");
    expect(stepStatus("details", "income", DETAILS_ONLY)).toBe("done");
    expect(stepStatus("income", "details", DETAILS_ONLY)).toBe("open");
    expect(stepStatus("review", "details", DETAILS_ONLY)).toBe("locked");
    expect(stepStatus("review", "income", COMPLETE)).toBe("open");
  });
});

describe("resolveView", () => {
  it("keeps the edit flag only on a step with fields, once the review is reachable", () => {
    expect(resolveView("details", "1", COMPLETE)).toEqual({ step: "details", edit: true });
    expect(resolveView("income", "1", COMPLETE)).toEqual({ step: "income", edit: true });
    expect(resolveView("review", "1", COMPLETE)).toEqual({ step: "review", edit: false });
  });

  it("drops the flag when a step is still incomplete", () => {
    expect(resolveView("details", "1", EMPTY_DRAFT)).toEqual({ step: "details", edit: false });
    expect(resolveView("details", "1", DETAILS_ONLY)).toEqual({ step: "details", edit: false });
  });

  it("only accepts edit=1, and falls back like resolveStep for a bad step", () => {
    expect(resolveView("details", "true", COMPLETE).edit).toBe(false);
    expect(resolveView("details", null, COMPLETE).edit).toBe(false);
    expect(resolveView("nope", "1", COMPLETE)).toEqual({ step: "details", edit: true });
    expect(resolveView("review", null, EMPTY_DRAFT)).toEqual({ step: "details", edit: false });
  });

  it("isEditableStep is true for details and income only", () => {
    expect(["details", "income", "review"].map((s) => isEditableStep(s as StepId))).toEqual([
      true,
      true,
      false,
    ]);
  });
});
