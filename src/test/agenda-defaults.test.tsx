import { fireEvent, render, screen, cleanup } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { AgendaDefaults, readDefaults } from "@/components/app/AgendaDefaults";

afterEach(() => {
  cleanup();
  localStorage.clear();
});
it("salva só para a conta atual e recupera as preferências ao reabrir", () => {
  const { unmount } = render(<AgendaDefaults id="a" />);
  fireEvent.click(screen.getByText("Preferências de novos lembretes"));
  fireEvent.change(screen.getByLabelText(/Horário/), { target: { value: "14:45" } });
  fireEvent.change(screen.getByLabelText(/Intervalo/), { target: { value: "45" } });
  fireEvent.change(screen.getByLabelText(/Limite/), { target: { value: "7" } });
  fireEvent.click(screen.getByText("Salvar preferências"));
  expect(readDefaults("a")).toEqual({
    remind_time: "14:45",
    reminder_interval_minutes: "45",
    reminder_limit: "7",
  });
  expect(readDefaults("b").remind_time).toBe("09:00");
  unmount();
  render(<AgendaDefaults id="a" />);
  expect(screen.getByLabelText(/Horário/)).toHaveValue("14:45");
});
it("ignora valores corrompidos ou fora dos limites", () => {
  localStorage.setItem("carblock:agenda:v1:a", "{");
  expect(readDefaults("a").reminder_limit).toBe("3");
  localStorage.setItem(
    "carblock:agenda:v1:a",
    JSON.stringify({ ...readDefaults("b"), reminder_limit: "21" }),
  );
  expect(readDefaults("a").reminder_limit).toBe("3");
});
