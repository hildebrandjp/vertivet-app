import { practice } from "../application/practice";
import { openDatabase } from "./database";
import { knexPracticeStore } from "./store";

const runtime = globalThis as typeof globalThis & {
  vertivetPracticeDatabase?: ReturnType<typeof openDatabase>;
  vertivetPractice?: ReturnType<typeof practice>;
};

export function getPracticeDatabase() {
  runtime.vertivetPracticeDatabase ??= openDatabase();
  return runtime.vertivetPracticeDatabase;
}

export function getPracticeService() {
  runtime.vertivetPractice ??= practice(
    knexPracticeStore(getPracticeDatabase()),
  );
  return runtime.vertivetPractice;
}
