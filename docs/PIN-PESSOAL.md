# PIN pessoal e recuperação administrativa

## Primeira entrada

Publique o aplicativo apenas depois da migração de PIN. Na primeira entrada, cada pessoa usa a própria senha e escolhe um PIN exclusivo de seis dígitos. Antes do cadastro, remova credenciais compartilhadas, altere senhas já sincronizadas e faça a primeira entrada em um perfil de navegador individual. Quem tiver acesso à senha poderá escolher o primeiro PIN enquanto a conta ainda estiver sem PIN. Repita esse cuidado após uma redefinição. PIN e senha são dois segredos memorizados e não equivalem a autenticação multifator.

O administrador deve guardar a chave exibida após criar o PIN em um cofre pessoal fora do computador compartilhado. O sistema guarda somente o resumo da chave. Não a envie por chat ou e-mail. Para substituir a chave, abra o menu do usuário, selecione **Trocar meu PIN** e depois **Renovar chave de recuperação**. A chave anterior perde a validade.

## Recuperação

- Após cinco erros, aguarde 15 minutos. O bloqueio também vale para o administrador.
- Se um colaborador esquecer o PIN, confira sua identidade pessoalmente e use **Colaboradores → Redefinir PIN**. Digite seu próprio PIN administrativo. As sessões anteriores perdem a autorização. O colaborador escolhe outro PIN na próxima entrada.
- Na tela de login, use **Esqueci meu PIN ou minha senha** com a chave administrativa, uma senha nova e outro PIN. O sistema informa o nome de usuário. Entre com ele, guarde a nova chave e atualize o e-mail em **Colaboradores → Editar**. Se a atualização da senha falhar, repita com a mesma chave e outra senha. A conta fica em recuperação até a conclusão.
- Se perder também a chave e o acesso, a recuperação requer verificação do proprietário pelo responsável pelo projeto Supabase. Não há PIN mestre ou redefinição por conversa.

## Implantação e verificação

O servidor usa uma impressão HMAC do PIN e um índice único. Use o mesmo segredo privado estável em todos os servidores que atendem o mesmo banco. Se CARBLOCK_PIN_SECRET não estiver configurado, a chave privada SUPABASE_SERVICE_ROLE_KEY já usada pelo servidor será utilizada. Antes de rotacionar essa chave preserve o segredo original em CARBLOCK_PIN_SECRET por meio do gerenciador de segredos. Nunca use variáveis públicas VITE para esses segredos.

A versão nova exige confirmação de PIN no servidor. O filtro PostgREST protege cada conta assim que ela inicia o cadastro. Para evitar bloquear o aplicativo antigo antes da publicação, há uma janela de compatibilidade para contas ainda não iniciadas. O banco encerra essa janela automaticamente quando toda a equipe ativa concluir o cadastro. Logo após publicar e verificar o acesso do administrador, execute scripts/enforce-personal-pin.sql para antecipar o encerramento e validar a proteção para toda a base. Prévia e produção podem compartilhar o banco. Não cadastrar PIN em prévia ligada à produção antes de publicar.

Verifique com contas de homologação a recusa de pedidos sem sessão confirmada, a recuperação e o uso único da autorização de uma ação sensível. O teste em supabase/tests/personal-pin.sql é para banco isolado. Nunca registre o corpo das requisições de autenticação, recuperação ou operações sensíveis.
