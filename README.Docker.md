### Building and running your application

When you're ready, start your application by running:
`docker compose up --build`.

Your application will be available at http://localhost:8000.

The `worker` and `redis` services are started alongside the web service. Optional
activity generation now returns a queued job immediately. Poll the returned
`status_url` until the job reports `completed` or `failed`; completed responses
include the generated activities.

Send the existing generation request to `POST /api/optional-activity/ai_generate/`.
It responds with HTTP `202` and a `job_id`, `status`, and `status_url`; poll that
URL with the same authenticated user to retrieve the job state and final result.

### Deploying your application to the cloud

First, build your image, e.g.: `docker build -t myapp .`.
If your cloud uses a different CPU architecture than your development
machine (e.g., you are on a Mac M1 and your cloud provider is amd64),
you'll want to build the image for that platform, e.g.:
`docker build --platform=linux/amd64 -t myapp .`.

Then, push it to your registry, e.g. `docker push myregistry.com/myapp`.

Consult Docker's [getting started](https://docs.docker.com/go/get-started-sharing/)
docs for more detail on building and pushing.

### References
* [Docker's Python guide](https://docs.docker.com/language/python/)