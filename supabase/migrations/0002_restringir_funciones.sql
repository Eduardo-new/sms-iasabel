-- La función de auditoría solo la ejecutan los triggers; nadie debe llamarla por la API.
revoke execute on function public.registrar_auditoria() from public, anon, authenticated;

-- rol_actual() la usan las políticas RLS (usuarios autenticados); el rol anónimo no la necesita.
revoke execute on function public.rol_actual() from public, anon;
grant execute on function public.rol_actual() to authenticated;
