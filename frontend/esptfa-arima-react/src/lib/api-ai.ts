import api from "./api";

export interface AIModel {
  id: number;
  name: string;
  provider: "Google";
  description: string;
  is_active: boolean;
  has_api_key: boolean;
  created_at: string;
  updated_at: string;
}

export interface AIModelInput {
  name: string;
  provider: "Google";
  description: string;
  is_active: boolean;
  api_key?: string;
}

export const getAIModels = async (): Promise<AIModel[]> => {
  const response = await api.get("/ai-model/");
  return response.data.results || response.data;
};

export const createAIModel = async (data: AIModelInput) => {
  const response = await api.post("/ai-model/", data);
  return response.data as AIModel;
};

export const updateAIModel = async (id: number, data: Partial<AIModelInput>) => {
  const response = await api.patch(`/ai-model/${id}/`, data);
  return response.data as AIModel;
};

export const deleteAIModel = async (id: number) => {
  await api.delete(`/ai-model/${id}/`);
};
