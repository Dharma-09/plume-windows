import { describe, expect, it } from "vitest";
import { classifyIntent } from "../intent";

const now = new Date(2026, 11, 16, 10, 20);

describe("Intent", () => {
  it('"to" in "add task to …" is a word of its own, never the start of "tomorrow" or "today"', () => {
    expect(classifyIntent("add task tomorrow 5pm call the bank")).toEqual({ kind: "task", text: "tomorrow 5pm call the bank" });
    expect(classifyIntent("add a task today buy milk")).toEqual({ kind: "task", text: "today buy milk" });
    expect(classifyIntent("add task to call mom at 6")).toEqual({ kind: "task", text: "call mom at 6" });
    expect(classifyIntent("add task: water the plants")).toEqual({ kind: "task", text: "water the plants" });
    expect(classifyIntent("new todo for friday renew passport")).toEqual({ kind: "task", text: "friday renew passport" });
  });
  it("remind me and 'to my tasks'", () => {
    expect(classifyIntent("Remind me to call mom at 6!")).toEqual({ kind: "task", text: "call mom at 6" });
    expect(classifyIntent("add drink water to my tasks")).toEqual({ kind: "task", text: "drink water" });
  });
  it("events say when", () => {
    expect(classifyIntent("I have an interview on Dec 23 at 3 pm", now)).toEqual({ kind: "event", text: "interview on Dec 23 at 3 pm" });
    expect(classifyIntent("dentist friday 10am", now)).toEqual({ kind: "event", text: "dentist friday 10am" });
    expect(classifyIntent("add lunch with Sam tomorrow noon to my calendar", now)?.kind).toBe("event");
    expect(classifyIntent("dentist", now)).toBeNull();
    expect(classifyIntent("what is the weather", now)).toBeNull();
    expect(classifyIntent("   ", now)).toBeNull();
  });
});
