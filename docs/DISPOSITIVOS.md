# Acesso por navegador

Antes da estreia, troque as senhas compartilhadas e desative a sincronização de senhas entre funcionários. Publique a versão atualizada e faça o primeiro acesso administrativo no navegador pessoal, no endereço oficial. A prévia usa o mesmo banco. O primeiro navegador do administrador é autorizado no cadastro inicial do PIN. Guarde a chave de recuperação offline.

Cada conta exige senha e PIN. Em Configurações → Segurança, confirme diretamente com o funcionário antes de autorizar um pedido. A autorização identifica o perfil do navegador por cookie. Em outro perfil ou aparelho, administradores com PIN já cadastrado entram com senha e PIN sem aprovação adicional. Colaboradores precisam de aprovação em cada novo navegador. O bloqueio é do perfil identificado pelo cookie. Limpar cookies cria outra identidade de navegador. Em caso de suspeita de acesso indevido, troque também senha e PIN. IP e localização dependem da hospedagem e não provam identidade.

Encerrar sessão permite novo login. Bloqueie o dispositivo em caso de perda. Sem outro navegador autorizado, a recuperação administrativa com a chave bloqueia os anteriores. Consulte também PIN-PESSOAL.md.

## Reversão

Em manutenção, guarde uma cópia de scripts/rollback-devices.sql antes de reverter o commit de dispositivos com git revert. Confira a referência backup/pre-dispositivos-7ff8254. Coordene a publicação do código anterior com a execução única do script pelo responsável pelo banco. O script restaura a função anterior do PIN e encerra sessões vinculadas a dispositivos. Preserva PINs, chaves, tabelas e histórico. Registre a reversão no histórico de migrações e use nova migração para reinstalar. A tag recupera código, não dados.
