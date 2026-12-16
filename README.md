



# Setup
- run bun run build to compile the frontend into the backend
- run python manage.py runserver to run the backend
    - this features the unified frontend

## AI model API key encryption

AI model API keys are encrypted in the database with Fernet. Generate a key
with:

```sh
python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
```

Set the result as `AI_MODEL_ENCRYPTION_KEY` in the environment or in
`esptfa_arima/.env`, then run `python manage.py migrate` from the
`esptfa_arima` directory. Keep this key secret and back it up securely:
existing API keys cannot be decrypted if it is lost, and changing it requires
re-encrypting stored keys first.

