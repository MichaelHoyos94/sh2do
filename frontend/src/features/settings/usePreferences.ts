import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { UpdateUserPreferencesRequest, UserPreferences } from '@/api/types';
import { getPreferences, updatePreferences } from './preferencesApi';

export const preferencesKey = ['users', 'me', 'preferences'] as const;

export const usePreferences = () => useQuery({ queryKey: preferencesKey, queryFn: getPreferences });

/** Actualización optimista: el switch cambia al instante y vuelve atrás si el guardado falla. */
export function useUpdatePreferences() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateUserPreferencesRequest) => updatePreferences(body),
    onMutate: async (body) => {
      await queryClient.cancelQueries({ queryKey: preferencesKey });
      const previous = queryClient.getQueryData<UserPreferences>(preferencesKey);
      queryClient.setQueryData<UserPreferences>(preferencesKey, body);
      return { previous };
    },
    onError: (_error, _body, context) =>
      queryClient.setQueryData(preferencesKey, context?.previous),
    onSuccess: (data) => queryClient.setQueryData(preferencesKey, data),
  });
}
