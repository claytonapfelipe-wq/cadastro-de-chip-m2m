import { toast } from "sonner";

// Chamar somente depois de interpretar a resposta da operação.
export const saveFeedback = {
  success(message = "Alterações salvas com sucesso.") {
    toast.success(message, { duration: 4500 });
  },
  warning(message: string) {
    toast.warning(message, { duration: 8000 });
  },
  error(error?: unknown) {
    const reason = error instanceof Error ? error.message : "";
    const network =
      /failed to fetch|networkerror|network request failed|timeout|timed out|load failed/i.test(
        reason,
      );
    const validation = error instanceof Error && error.name === "ZodError";
    // Nunca copiar respostas técnicas, credenciais ou o conteúdo do formulário para o aviso.
    toast.error(
      network ? "Não foi possível confirmar se os dados foram salvos." : "Não foi possível salvar.",
      {
        description: network
          ? "Confira a conexão e atualize a lista antes de tentar novamente."
          : validation
            ? "Revise os dados informados e tente novamente."
            : "Confira os dados e tente novamente. Se o problema continuar, contate o suporte.",
        duration: 8000,
      },
    );
  },
};
