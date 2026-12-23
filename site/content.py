"""Optimizer Step website content: site facts, tracks, labs, videos and FAQs.

Edit the words here, then run `python scripts/build_pages.py` to rebuild /docs.
Keep facts true: the build publishes everything in this file.
"""

SITE = {
    "name": "Optimizer Step",
    "url": "https://www.optimizerstep.com",
    "email": "admin@optimizerstep.com",
    "phone": "",
    "address": "",
    "tagline": "Make the model make sense.",
    "youtube": "https://www.youtube.com/@optimizerstep",
    "instagram": "https://www.instagram.com/optimizerstep/",
    "linkedin": "https://www.linkedin.com/in/kalluri-venkatesh-3a2046204/",
    "x": "https://x.com/optimizerstep",
    "x_handle": "@optimizerstep",
    "instructor": "Kalluri Venkatesh",
    "instructor_first": "Venkatesh",
    "subscribers": "4,300+",
    "videos": "120+",
    "capacity": 100,
    # planned_price / price_* are filled in from PRICE_TIERS further down.
    "policy_updated": "23 December 2026",
    "founding_closed": "23 December 2026",
    # Meta Business settings > Brand safety > Domains: proves to Meta that the Optimizer Step
    # business portfolio owns optimizerstep.com. Keep it in <head> on the home page.
    "facebook_domain_verification": "jmv9t7o5fqeidwmqgq9tad9666v746",
}

# YouTube videos from the Optimizer Step channel used on track and lab pages.
# hindi=True only where the YouTube title itself says the video is in Hindi.
VIDEOS = {
    "D37cTKjtXvU": {"title": "Welcome to Optimizer Step: learn AI and ML with maths, theory, coding and projects"},
    "I0UKTp3-ndg": {"title": "Python for AI/ML beginners: learn only what you actually need"},
    "ajsZtbeUxGs": {"title": "The only maths you need for AI/ML: a beginner roadmap"},
    "9tOL3HL1dxo": {"title": "Complete AI/ML laptop setup: Python, Miniconda, VS Code, Jupyter"},
    "IyYEGcmmaak": {"title": "Gradient descent: why one number breaks AI training", "hindi": True},
    "U_wsdhuWNNg": {"title": "I gave an AI only wrong answers. It scored 100% (overfitting)", "hindi": True},
    "v1hW3qx8B98": {"title": "Backpropagation: what loss.backward() really does", "hindi": True},
    "Ls7wg-NQ5Os": {"title": "Activation functions: 2,513 weights lost to 3 weights", "hindi": True},
    "AZ0jMY8ADXA": {"title": "SGD vs Momentum vs Adam: optimizers explained visually", "hindi": True},
    "PkXMxcr6EnE": {"title": "Why my neural network failed the exam (PyTorch)", "hindi": True},
    "LcyPUf5G8ks": {"title": "Scalars, vectors, matrices and tensors explained"},
    "FxMcnUEBBTs": {"title": "Vectors explained for AI/ML beginners: how AI sees data"},
    "vd40uSemRrE": {"title": "Dot product vs cosine similarity: which one finds the better match?"},
    "9rOP9QWqjYo": {"title": "Local RAG pipeline, part 3: text embeddings in Python"},
    "0tAXcUa4wRU": {"title": "Local RAG pipeline from scratch, part 1: architecture and setup"},
    "c5FX2rCTYKs": {"title": "Local RAG pipeline, part 2: PDF extraction and chunking"},
    "-oKrOiQFYEk": {"title": "RAG pipeline, part 4: semantic search with ChromaDB"},
    "ez6soUPWtL4": {"title": "A RAG pipeline that cites its sources accurately"},
}

TRACKS = [
    {
        "id": "foundations",
        "slug": "ml-foundations",
        "seo_title": "ML Foundations: Machine Learning Course for Beginners",
        "seo_description": "Free machine learning course for beginners: how data becomes features, how gradient descent trains a model, and how to test it. Free for everyone.",
        "icon": "∑",
        "level": "Beginner",
        "title": "ML Foundations",
        "tagline": "Understand the algorithms before you reach for a library.",
        "intro": "Start from zero and learn how machine learning really works: how data becomes features, how a model learns with gradient descent, and how to tell whether it is any good.",
        "tags": ["Python", "NumPy", "Scikit-learn", "Regression"],
        "modules": [
            ("Data, features and train/test splits", "Turn raw data into features, split it honestly, and avoid fooling yourself with leaked information."),
            ("Regression and gradient descent", "Fit lines and curves, define a loss, and watch gradient descent minimize it step by step."),
            ("Classification, trees and evaluation", "Predict categories, read a confusion matrix, and choose metrics that match the problem."),
            ("Model selection and practical pitfalls", "Spot overfitting, use validation data, and pick a model you can defend."),
        ],
        "project": "Predict a real-world outcome and explain the model.",
        "project_detail": "You will take a real dataset from raw table to trained model, then explain which features drive the predictions and where the model goes wrong.",
        "audience": "Complete beginners, students and developers who want solid fundamentals before deep learning.",
        "background": "Basic coding familiarity helps. The track starts with the core ideas and guided Python examples.",
        "lab": "gradient-descent",
        "videos": ["I0UKTp3-ndg", "ajsZtbeUxGs", "IyYEGcmmaak", "U_wsdhuWNNg"],
    },
    {
        "id": "deep-learning",
        "slug": "deep-learning-vision",
        "seo_title": "Deep Learning & Computer Vision Course with PyTorch",
        "seo_description": "Deep learning course in PyTorch: tensors, autograd, a neural network built by hand, then CNNs on real images.",
        "icon": "◈",
        "level": "Intermediate",
        "title": "Deep Learning & Vision",
        "tagline": "Build neural networks and make images useful.",
        "intro": "Go from tensors and autograd to convolutional networks. Build a neural network by hand first, then train and debug real image models in PyTorch.",
        "tags": ["PyTorch", "Neural networks", "CNNs", "Computer vision"],
        "modules": [
            ("Tensors, autograd and training loops", "Learn the PyTorch building blocks and write a training loop you understand line by line."),
            ("Neural networks from scratch", "Build layers, activations and backpropagation by hand, so nothing is a black box."),
            ("Convolutional models for images", "See how convolutions pick out edges and shapes, and build a CNN that classifies images."),
            ("Transfer learning and model debugging", "Reuse pretrained models and diagnose the bugs that make training fail."),
        ],
        "project": "Train an image classifier with PyTorch.",
        "project_detail": "You will train, evaluate and debug an image classifier in PyTorch, then improve it with transfer learning.",
        "audience": "Learners who know Python and the ML basics and want to understand deep learning properly.",
        "background": "Comfortable with Python. ML Foundations or similar experience recommended.",
        "lab": "decision-boundary",
        "videos": ["v1hW3qx8B98", "Ls7wg-NQ5Os", "AZ0jMY8ADXA", "PkXMxcr6EnE"],
    },
    {
        "id": "nlp",
        "slug": "nlp-transformers",
        "seo_title": "NLP & Transformers Course: Embeddings and Attention",
        "seo_description": "NLP course: tokens, embeddings, similarity and the attention behind transformers, then a text classifier you build.",
        "icon": "⌘",
        "level": "Intermediate",
        "title": "NLP & Transformers",
        "tagline": "Turn text into useful signals and understand attention.",
        "intro": "Learn how machines read: tokens, embeddings, similarity and the attention mechanism behind transformers. Then build a text classifier and study the mistakes it makes.",
        "tags": ["NLP", "Embeddings", "Attention", "Transformers"],
        "modules": [
            ("Tokenization and text features", "Split text into tokens and turn words into numbers a model can use."),
            ("Embeddings and semantic similarity", "Represent meaning as vectors and measure how close two pieces of text are."),
            ("Attention and transformer intuition", "Understand how attention decides which words matter: the core idea behind transformers."),
            ("Text classification and evaluation", "Build a classifier, evaluate it fairly, and learn from the examples it gets wrong."),
        ],
        "project": "Build a text classifier and inspect its errors.",
        "project_detail": "You will build a text classifier, measure it honestly, and dig into the examples it misclassifies to understand why.",
        "audience": "Learners who want to understand the ideas behind modern language models, not just call an API.",
        "background": "Python and ML Foundations-level knowledge recommended.",
        "lab": "attention",
        "videos": ["FxMcnUEBBTs", "vd40uSemRrE", "9rOP9QWqjYo"],
    },
    {
        "id": "rag",
        "slug": "rag",
        "seo_title": "RAG Course: Build LLM Apps on Your Own Data",
        "seo_description": "RAG course: prepare documents, retrieve the right chunks, generate answers with citations and measure where it fails.",
        "icon": "▤",
        "level": "Advanced",
        "title": "Build with RAG",
        "tagline": "Connect language models to your own knowledge base.",
        "intro": "Build retrieval-augmented generation the careful way: prepare documents, retrieve the right chunks, generate grounded answers with citations, and measure where the system fails.",
        "tags": ["RAG", "Vector search", "LLMs", "Evaluation"],
        "modules": [
            ("Chunking and document preparation", "Extract text from real documents and split it into chunks that retrieve well."),
            ("Retrieval and vector similarity", "Embed chunks, search a vector store, and tune retrieval quality."),
            ("Grounded generation and citations", "Prompt a language model to answer only from retrieved sources, with citations."),
            ("Evaluate answers and failure cases", "Measure answer quality and find the failure cases before your users do."),
        ],
        "project": "Create a grounded question-answering workflow.",
        "project_detail": "You will build a question-answering system over your own documents that cites its sources, then evaluate where it breaks.",
        "audience": "Developers who want to build reliable LLM applications on their own data.",
        "background": "Comfortable with Python and APIs. NLP basics help.",
        "lab": "attention",
        "videos": ["0tAXcUa4wRU", "c5FX2rCTYKs", "-oKrOiQFYEk", "ez6soUPWtL4"],
    },
]

# Free courses added 5 Dec 2026. They sit outside the four launch tracks and the price ladder: free for everyone,
# seats now, start date by email. Sign-ups from these pages arrive as "undecided" with the page in "Signup page".
NEW_COURSES = [
    {
        "id": "ai-full-course",
        "slug": "ai-full-course",
        "seo_title": "AI Full Course for Beginners: LLMs, RAG & AI Agents",
        "seo_description": "Free AI course for beginners: run free AI on your own laptop, then build RAG and an AI agent app step by step. No paid API key needed.",
        "icon": "✦",
        "level": "Beginner",
        "kind": "Full course",
        "title": "AI Full Course: Zero to Agents",
        "tagline": "Run free AI on your own laptop, then build RAG and AI agents step by step.",
        "intro": "Start with basic Python and finish with an AI agent app you built and tested yourself. Every lesson runs on free tools on your own laptop, and every claim is measured on screen: no paid API key, no hype.",
        "tags": ["LLMs", "Prompting", "RAG", "AI agents", "Free tools"],
        "modules": [
            ("How AI really works", "Run a ChatGPT-like model free on your laptop with Ollama, build a tiny learning machine in Python, and see where wrong answers and hallucinations come from."),
            ("Talking to LLMs", "Write prompts that measurably move a score, and get reliable JSON out of a model with schemas and Python checks."),
            ("Giving AI your knowledge", "Search by meaning with embeddings, build RAG that answers from your own PDF with page numbers, then find and fix where it fails."),
            ("Agents, evals and shipping", "Give the model tools, build your first agent loop, test it like an engineer, defend it against prompt injection and ship it as a web app."),
        ],
        "project": "Ship your own AI agent app with a scorecard.",
        "project_detail": "You will put an AI agent in a small web app, test it with your own evaluation harness, and publish its scores in the README: a project you can show in interviews.",
        "audience": "Beginners and students who know basic Python and want to build real AI apps, not just use chatbots.",
        "background": "Basic Python (variables, lists, functions). Any laptop works; a GPU is optional.",
        "lab": "attention",
        "videos": ["9tOL3HL1dxo", "I0UKTp3-ndg", "vd40uSemRrE", "0tAXcUa4wRU"],
        "catalog_line": "Run free LLMs on your laptop, then build RAG and agents.",
    },
    {
        "id": "agentic-ai",
        "slug": "agentic-ai",
        "seo_title": "Agentic AI Course: Build AI Agents with Tools & Evals",
        "seo_description": "Free agentic AI course: build AI agents in plain Python with tool calling, memory and planning, then test them with evals and guard against prompt injection.",
        "icon": "⟳",
        "level": "Intermediate",
        "kind": "Course",
        "title": "Agentic AI: Build AI Agents",
        "tagline": "Build agents that use tools, plan multi-step work and stay safe.",
        "intro": "Go beyond chatbots. Build AI agents from scratch in plain Python: tool calling, the think-act-observe loop, memory and planning. Then measure them with evals and guard them against prompt injection, the way AI teams do in production.",
        "tags": ["Tool calling", "Agent loop", "Memory", "Evals", "Guardrails"],
        "modules": [
            ("Tool calling from scratch", "Let a language model call your Python functions, and see when tools beat the model's own guesses."),
            ("The agent loop", "Build think, act and observe with several tools, a step limit and loop detection."),
            ("Memory and planning", "Keep the right context across steps and break big goals into tasks an agent can finish."),
            ("Evals and guardrails", "Score your agent on fixed tasks, catch silent regressions, and block prompt-injection attacks."),
        ],
        "project": "Build a tool-using agent and prove it works with evals.",
        "project_detail": "You will build an agent that completes multi-step tasks with real tools, then test it on a fixed task set and harden it against prompt injection.",
        "audience": "Developers and students who know Python and LLM basics and want to build AI agents.",
        "background": "Comfortable with Python. The AI Full Course or similar LLM basics recommended.",
        "lab": "attention",
        "videos": ["ez6soUPWtL4", "-oKrOiQFYEk"],
        "catalog_line": "Tools, the agent loop, memory, evals and guardrails.",
    },
    {
        "id": "claude",
        "slug": "claude-code",
        "seo_title": "Claude Code Tutorial: Build Real Projects with Claude",
        "seo_description": "Free Claude Code tutorial: plan with Claude, then let Claude Code read your project, write changes, run tests and fix bugs while you stay in control.",
        "icon": "❯",
        "level": "Beginner",
        "kind": "Tutorial",
        "title": "Claude & Claude Code Tutorial",
        "tagline": "Use Claude as your coding partner: plan, build, test and ship.",
        "intro": "Learn to work with Claude the way professional developers do. Use Claude to learn and plan, then let Claude Code read your project, write changes, run tests and fix bugs, while you stay in control of every step.",
        "tags": ["Claude", "Claude Code", "AI coding", "Projects"],
        "modules": [
            ("Claude for learning and planning", "Ask better questions, plan a project, and turn a rough idea into clear steps."),
            ("Claude Code setup and first tasks", "Install Claude Code, open a real project, and give it tasks in plain language."),
            ("Working safely with an AI coder", "Review plans and diffs, use permissions, and keep tests in charge of what counts as done."),
            ("Build and ship a project", "Take a project from empty folder to working app with Claude Code, then explain every part of it."),
        ],
        "project": "Build and ship an app with Claude Code.",
        "project_detail": "You will build a working project with Claude Code, review every change it makes, and finish with code you understand and can explain.",
        "audience": "Students and developers who want to code faster with AI without losing understanding.",
        "background": "Basic coding helps. Claude Code needs a paid Claude plan or API credits; the tutorial itself is free.",
        "lab": "gradient-descent",
        "videos": ["9tOL3HL1dxo", "I0UKTp3-ndg"],
        "catalog_line": "Plan, write and review real code with Claude as your pair.",
        "note": "Optimizer Step is independent and not affiliated with Anthropic. Claude and Claude Code are Anthropic's products.",
    },
    {
        "id": "antigravity",
        "slug": "antigravity",
        "seo_title": "Google Antigravity Tutorial for Beginners",
        "seo_description": "Free Google Antigravity tutorial for beginners: install it, hand tasks to AI agents, review their plans, test their work in the browser and ship an app.",
        "icon": "◬",
        "level": "Beginner",
        "kind": "Tutorial",
        "title": "Google Antigravity Tutorial",
        "tagline": "Build apps with AI agents in Google's agent-first code editor.",
        "intro": "Learn Google Antigravity from the first install to a finished app. Hand tasks to AI agents, read the plans and artifacts they produce, test their work in the browser, and stay the engineer who decides what ships.",
        "tags": ["Antigravity", "AI agents", "AI coding", "Projects"],
        "modules": [
            ("Setup and a tour of the editor", "Install Antigravity, open a project and learn where agents, plans and artifacts live."),
            ("Give agents real tasks", "Write tasks agents can finish, and read their plans before they touch your code."),
            ("Review, test and fix agent work", "Check every change, test it in the browser, and send precise fixes back to the agent."),
            ("Build a complete app", "Take an app from idea to working project with agents, and understand every part of it."),
        ],
        "project": "Build a complete app with Antigravity's agents.",
        "project_detail": "You will build a working app with Antigravity's agents, review and test what they produce, and finish with a project you can explain.",
        "audience": "Students and developers who want to build faster with AI coding agents.",
        "background": "Basic coding helps. No AI experience needed.",
        "lab": "gradient-descent",
        "videos": ["9tOL3HL1dxo", "I0UKTp3-ndg"],
        "catalog_line": "Build apps with AI agents in Google's agent-first IDE.",
        "note": "Optimizer Step is independent and not affiliated with Google. Antigravity is Google's product.",
    },
]

LABS = [
    {
        "id": "regression",
        "slug": "gradient-descent",
        "number": "01",
        "nav": "Gradient Descent",
        "name": "Gradient descent visualizer",
        "chip": "REGRESSION",
        "h1": "Watch gradient descent <em>learn a curve.</em>",
        "lead": "Add or drag points, then watch gradient descent fit a curve one step at a time. Change the learning rate to see training converge, crawl or explode.",
        "card": "Drag points and watch a model fit them one optimizer step at a time. Push the learning rate until training explodes.",
        "title": "Gradient Descent Visualization: Interactive Demo",
        "description": "Interactive gradient descent visualization: drag points, change the learning rate and watch the loss fall one optimizer step at a time. Free, in your browser.",
        "track": "foundations",
        "videos": ["IyYEGcmmaak", "AZ0jMY8ADXA"],
    },
    {
        "id": "boundary",
        "slug": "decision-boundary",
        "number": "02",
        "nav": "Decision Boundary",
        "name": "Decision boundary visualizer",
        "chip": "CLASSIFICATION",
        "h1": "Paint data and see the <em>decision boundary.</em>",
        "lead": "Paint two classes of points and compare how k-nearest neighbours, logistic regression and a small neural network draw the line between them.",
        "card": "Paint two classes and compare how KNN, logistic regression and a small neural network separate them, including XOR.",
        "title": "Decision Boundary Visualizer: KNN, Logistic, Neural Net",
        "description": "Paint two classes of points and compare the decision boundaries of k-nearest neighbours, logistic regression and a small neural network. Free interactive lab.",
        "track": "deep-learning",
        "videos": ["Ls7wg-NQ5Os", "v1hW3qx8B98"],
    },
    {
        "id": "clusters",
        "slug": "k-means",
        "number": "03",
        "nav": "K-Means Clustering",
        "name": "K-means clustering visualizer",
        "chip": "CLUSTERING",
        "h1": "Watch k-means <em>find the clusters.</em>",
        "lead": "Step through k-means clustering: points join their nearest centroid, then each centroid moves to the middle of its group.",
        "card": "Step through k-means: watch centroids move, inertia fall, and see why rings break the algorithm.",
        "title": "K-Means Clustering Visualizer: Interactive Demo",
        "description": "Step through k-means clustering in your browser. Change K and the dataset, watch centroids move and inertia fall, and see where k-means fails.",
        "track": "foundations",
        "videos": ["FxMcnUEBBTs"],
    },
    {
        "id": "attention",
        "slug": "attention",
        "number": "04",
        "nav": "Text Attention",
        "name": "Attention visualizer",
        "chip": "NLP",
        "h1": "See how attention <em>weighs words.</em>",
        "lead": "Type a short phrase, choose a word, and inspect a simplified attention map: similarity scores turned into weights with softmax.",
        "card": "Type a phrase, pick a word, and see similarity scores turn into attention weights with softmax.",
        "title": "Attention Visualizer: How Transformer Attention Works",
        "description": "Type a phrase and see a simplified transformer attention map: word vectors, dot-product similarity and softmax weights. Free interactive NLP lab.",
        "track": "nlp",
        "videos": ["vd40uSemRrE", "FxMcnUEBBTs"],
    },
]

LAB_EXPLAINERS = {
    "regression": """
<h2>How gradient descent works</h2>
<p>The model is a polynomial: a curve described by a few weights. Training means finding the weights that make the curve pass as close as possible to your points.</p>
<h3>1. Measure the error</h3>
<p>For every point the model makes a prediction, and we measure how far off it is. Squaring those errors and averaging them gives the <strong>mean squared error</strong>: the loss shown in the panel.</p>
<h3>2. Step downhill</h3>
<p>The gradient says how the loss changes when each weight moves a little. Gradient descent moves every weight a small step against it: <code>w = w − learning_rate × gradient</code>. Repeat, and the loss falls. In PyTorch this update is one call to <a href="/pytorch-optimizer-step/">optimizer.step()</a>.</p>
<h3>3. Pick the learning rate carefully</h3>
<p>Too small and training crawls. Too large and every step overshoots the minimum, so the loss explodes. Try the <strong>Exploding</strong> preset, then lower the rate.</p>
<h3>4. Match the model to the data</h3>
<p>A degree-1 model can only draw a straight line. Higher degrees can bend, but they can also start chasing noise. That trade-off is where overfitting begins.</p>
""",
    "boundary": """
<h2>How the three classifiers draw the line</h2>
<p>Every spot on the plane gets a predicted class, and the shading shows those predictions. The edge between the colours is the decision boundary.</p>
<h3>K-nearest neighbours</h3>
<p>KNN has no training step. To classify a spot it finds the K closest examples and takes a vote. A small K follows every point, outliers included. A larger K gives a smoother boundary.</p>
<h3>Logistic regression</h3>
<p>Logistic regression learns one weighted sum of the inputs and passes it through a sigmoid. Its boundary is always a straight line, which is why it fails on the <strong>XOR</strong> preset. The regularization slider pulls the weights toward zero.</p>
<h3>A small neural network</h3>
<p>The network adds a hidden layer of tanh units. Each unit draws its own line and the output combines them, so the boundary can bend around XOR. More hidden units give it more flexibility.</p>
<p>Train accuracy only tells you how well a model fits the points it has seen. A model that scores 100% here can still fail on new data.</p>
""",
    "clusters": """
<h2>How k-means finds clusters</h2>
<p>K-means is unsupervised: the points have no labels. It looks for K groups by repeating two steps until nothing changes.</p>
<h3>1. Assign</h3>
<p>Every point joins the cluster of its nearest centroid (the stars).</p>
<h3>2. Update</h3>
<p>Every centroid moves to the average position of the points assigned to it.</p>
<h3>Inertia</h3>
<p>Inertia is the average squared distance from each point to its centroid. Neither step can increase it, which is why k-means always settles. It can settle on a poor solution, so regenerate the data and compare.</p>
<h3>Where k-means struggles</h3>
<p>K-means assumes round, similar-sized clusters. Choose the <strong>Rings</strong> dataset: the two rings are obvious to you, but k-means cuts them into wedges.</p>
""",
    "attention": """
<h2>How this attention map works</h2>
<p>In a transformer, each word looks at the other words and decides how much attention to pay to each one. This lab shows the core of that idea with a simplified model.</p>
<h3>1. Words become vectors</h3>
<p>Each word becomes a small vector of numbers. Here the vectors come from the word's letters, which keeps the lab fast and predictable. Real models learn these embeddings from data.</p>
<h3>2. Similarity becomes a score</h3>
<p>The selected word (the query) is compared with every word using a dot product. Similar vectors get higher scores.</p>
<h3>3. Softmax turns scores into weights</h3>
<p>Softmax converts the scores into weights that add up to 100%. The sharpness slider scales the scores first: higher sharpness focuses attention on the best match, lower spreads it out.</p>
<p>Real transformers use separate learned query, key and value vectors and many attention heads, but the central step, similarity followed by softmax, is the same.</p>
""",
}

LAB_FAQS = {
    "regression": [
        ("What is gradient descent?",
         "Gradient descent is how most machine learning models learn. It measures the loss, computes the gradient (how the loss changes when each weight moves a little), and moves every weight a small step in the direction that lowers the loss. Repeating that step trains the model."),
        ("What does the learning rate do?",
         "It sets the size of each step: new weight = old weight &minus; learning rate &times; gradient. Too small and training crawls. Too large and every step overshoots the minimum, so the loss grows instead of falling. Try the <strong>Exploding</strong> preset above."),
        ("How is this related to optimizer.step() in PyTorch?",
         'Every update you see in this lab is one optimizer step. In PyTorch, <code>loss.backward()</code> computes the gradients and <code>optimizer.step()</code> applies the update. See <a href="/pytorch-optimizer-step/">what optimizer.step() does</a>, with outputs from a real run.'),
    ],
    "boundary": [
        ("What is a decision boundary?",
         "It is the line or curve where a classifier's prediction switches from one class to the other. Points on one side get one label, points on the other side get the other."),
        ("Why can't logistic regression solve XOR?",
         "Logistic regression computes one weighted sum of the inputs, so its boundary is always a straight line. XOR needs more than one line. A neural network with a hidden layer combines several lines into one bent boundary."),
        ("How does K change a KNN decision boundary?",
         "A small K follows every training point, noise included, so the boundary is jagged. A larger K takes a vote over more neighbours and gives a smoother boundary that can miss small details."),
    ],
    "clusters": [
        ("What is k-means clustering?",
         "K-means is an unsupervised algorithm that splits unlabelled points into K groups. It repeats two steps until the groups stop changing: assign each point to its nearest centroid, then move each centroid to the average of its points."),
        ("How do I choose K in k-means?",
         "Try several values of K and compare the inertia. Inertia keeps falling as K grows, so look for the elbow where one more cluster stops helping much. K should also match how many groups make sense for your data."),
        ("When does k-means fail?",
         "When the clusters are not round and similar in size: rings, long thin shapes or groups of very different density. Try the <strong>Rings</strong> dataset above. K-means can also settle on a poor answer from a bad start, which is why libraries run it several times from different starting centroids."),
    ],
    "attention": [
        ("What is attention in a transformer?",
         "Attention lets each word build its meaning from the other words in the sentence. The model scores how relevant every word is to the current one, turns the scores into weights with softmax, and takes a weighted mix of the words' vectors."),
        ("Why does attention use softmax?",
         "Softmax turns any list of scores into positive weights that add up to 1, so the model can take a weighted average. High scores dominate; low scores fade but never become exactly zero."),
        ("How is this lab different from a real transformer?",
         "Here the word vectors come from the letters, and one vector plays the query, key and value. Real transformers learn their embeddings, use separate learned query, key and value vectors, scale the scores by the square root of the vector size and run many attention heads in parallel."),
    ],
}

# The PyTorch optimizer.step() guide. Every output below was printed by the code above it (PyTorch 2.13, CPU).
STEP_GUIDE = {
    "slug": "pytorch-optimizer-step",
    "title": "What optimizer.step() Does in PyTorch, Step by Step",
    "description": "optimizer.step() moves every weight using the gradients from loss.backward(). One SGD step by hand, the loop order and the zero_grad bug, with real outputs.",
    "torch": "2.13",
    "videos": ["v1hW3qx8B98", "AZ0jMY8ADXA"],
    "runs": {
        "one_step": (
"""import torch

w = torch.tensor([2.0], requires_grad=True)
optimizer = torch.optim.SGD([w], lr=0.05)

x = torch.tensor([3.0])
y = torch.tensor([12.0])

loss = ((w * x - y) ** 2).mean()
loss.backward()

print("loss:", loss.item())
print("weight before step:", w.item())
print("gradient:", w.grad.item())

optimizer.step()
print("weight after step:", round(w.item(), 4))""",
"""loss: 36.0
weight before step: 2.0
gradient: -36.0
weight after step: 3.8"""),
        "loop": (
"""import torch

w = torch.tensor([2.0], requires_grad=True)
optimizer = torch.optim.SGD([w], lr=0.05)
x = torch.tensor([3.0])
y = torch.tensor([12.0])

for step in range(1, 6):
    optimizer.zero_grad()
    loss = ((w * x - y) ** 2).mean()
    loss.backward()
    optimizer.step()
    print(f"step {step}: loss {loss.item():.6f} -> w {w.item():.4f}")""",
"""step 1: loss 36.000000 -> w 3.8000
step 2: loss 0.359999 -> w 3.9800
step 3: loss 0.003600 -> w 3.9980
step 4: loss 0.000036 -> w 3.9998
step 5: loss 0.000000 -> w 4.0000"""),
        "no_zero_grad": (
"""import torch

w = torch.tensor([2.0], requires_grad=True)
optimizer = torch.optim.SGD([w], lr=0.05)
x = torch.tensor([3.0])
y = torch.tensor([12.0])

for step in range(1, 4):
    loss = ((w * x - y) ** 2).mean()
    loss.backward()
    optimizer.step()
    print(f"step {step}: grad {w.grad.item():.2f} -> w {w.item():.4f}")""",
"""step 1: grad -36.00 -> w 3.8000
step 2: grad -39.60 -> w 5.7800
step 3: grad -7.56 -> w 6.1580"""),
        "no_backward": (
"""import torch

w = torch.tensor([2.0], requires_grad=True)
optimizer = torch.optim.SGD([w], lr=0.05)

print("gradient:", w.grad)
optimizer.step()
print("weight after step:", w.item())""",
"""gradient: None
weight after step: 2.0"""),
        "adam": (
"""import torch

x = torch.tensor([3.0])
y = torch.tensor([12.0])

for name in ["SGD", "Adam"]:
    w = torch.tensor([2.0], requires_grad=True)
    if name == "SGD":
        optimizer = torch.optim.SGD([w], lr=0.05)
    else:
        optimizer = torch.optim.Adam([w], lr=0.05)
    loss = ((w * x - y) ** 2).mean()
    loss.backward()
    optimizer.step()
    print(f"{name}: gradient {w.grad.item()} -> w {w.item():.4f}")""",
"""SGD: gradient -36.0 -> w 3.8000
Adam: gradient -36.0 -> w 2.0500"""),
    },
}

# Interactive lab markup. IDs are used by assets/js/playground.js.
LAB_PANELS = {
    "regression": """
<div class="lab-panel" id="panel-regression">
  <div class="lab-intro"><div><span class="eyebrow no-line">Lab 01 / Signature experiment</span><h2>Optimizer Step</h2><p>Add or drag points, then watch gradient descent learn the curve one step at a time.</p></div><span class="lab-chip">REGRESSION</span></div>
  <div class="lab-layout">
    <div class="lab-canvas-wrap"><canvas id="regressionCanvas" width="720" height="430" aria-label="Regression plot. Click or tap to add a point; drag points to move them."></canvas><p class="canvas-hint">Click to add a point · Drag to move one</p></div>
    <div class="lab-controls">
      <label>Learning rate <output id="lrValue">0.080</output><input id="learningRate" type="range" min="0.005" max="1.5" step="0.005" value="0.08"></label>
      <label>Polynomial degree <output id="degreeValue">2</output><input id="degree" type="range" min="1" max="4" step="1" value="2"></label>
      <div class="control-buttons"><button class="button button-primary" id="regRun" type="button">Pause training</button><button class="button button-outline" id="regReset" type="button">Reset</button></div>
      <div class="preset-row"><span>Try a preset</span><button data-reg-preset="linear" type="button">Linear</button><button data-reg-preset="curve" type="button">Curve</button><button data-reg-preset="explode" type="button">Exploding</button></div>
      <div class="metrics"><div><span>Loss</span><strong id="regLoss">—</strong></div><div><span>Steps</span><strong id="regSteps">0</strong></div></div>
      <p class="lab-insight" id="regInsight" aria-live="polite">Each step nudges the weights in the direction that reduces the loss.</p>
    </div>
  </div>
</div>""",
    "boundary": """
<div class="lab-panel" id="panel-boundary">
  <div class="lab-intro"><div><span class="eyebrow no-line">Lab 02 / Classification</span><h2>Decision Boundary Painter</h2><p>Paint examples of two classes and see where each classifier draws the line.</p></div><span class="lab-chip">CLASSIFICATION</span></div>
  <div class="lab-layout">
    <div class="lab-canvas-wrap"><canvas id="boundaryCanvas" width="720" height="430" aria-label="Classification plane. Click or tap to add a point of the selected class."></canvas><p class="canvas-hint">Pick a class · Click to paint</p></div>
    <div class="lab-controls">
      <label>Algorithm<select id="boundaryAlgorithm"><option value="knn">K-nearest neighbours</option><option value="logistic">Logistic regression</option><option value="neural">Small neural network</option></select></label>
      <div class="class-picker" role="group" aria-label="Paint class"><span>Paint class</span><button class="class-button" data-class="0" type="button" aria-pressed="true">● Indigo</button><button class="class-button" data-class="1" type="button" aria-pressed="false">● Coral</button></div>
      <label id="boundaryParamLabel">Neighbours (K) <output id="boundaryParamValue">5</output><input id="boundaryParam" type="range" min="1" max="15" step="2" value="5"></label>
      <div class="preset-row"><span>Try a preset</span><button data-boundary-preset="diagonal" type="button">Diagonal</button><button data-boundary-preset="xor" type="button">XOR</button><button data-boundary-preset="clear" type="button">Clear</button></div>
      <div class="metrics"><div><span>Points</span><strong id="boundaryPoints">0</strong></div><div><span>Train accuracy</span><strong id="boundaryAccuracy">—</strong></div></div>
      <p class="lab-insight" id="boundaryInsight" aria-live="polite">KNN votes with the nearest examples.</p>
    </div>
  </div>
</div>""",
    "clusters": """
<div class="lab-panel" id="panel-clusters">
  <div class="lab-intro"><div><span class="eyebrow no-line">Lab 03 / Unsupervised learning</span><h2>K-Means Sandbox</h2><p>Watch centroids move as the algorithm groups unlabelled data.</p></div><span class="lab-chip">CLUSTERING</span></div>
  <div class="lab-layout">
    <div class="lab-canvas-wrap"><canvas id="clusterCanvas" width="720" height="430" aria-label="K-means plot showing data points and centroids."></canvas><p class="canvas-hint">Stars are centroids · Colours show clusters</p></div>
    <div class="lab-controls">
      <label>Number of clusters (K) <output id="clusterKValue">3</output><input id="clusterK" type="range" min="2" max="6" step="1" value="3"></label>
      <label>Dataset<select id="clusterDataset"><option value="blobs">Blobs</option><option value="rings">Rings</option><option value="random">Random</option></select></label>
      <div class="control-buttons"><button class="button button-primary" id="clusterStep" type="button">Step once</button><button class="button button-outline" id="clusterAuto" type="button">Auto-run</button></div>
      <button class="quiet-button" id="clusterReset" type="button">Regenerate dataset</button>
      <div class="metrics"><div><span>Iteration</span><strong id="clusterIteration">0</strong></div><div><span>Inertia</span><strong id="clusterInertia">—</strong></div></div>
      <p class="lab-insight" id="clusterInsight" aria-live="polite">Each step assigns points to the nearest centroid, then moves each centroid to the middle of its group.</p>
    </div>
  </div>
</div>""",
    "attention": """
<div class="lab-panel" id="panel-attention">
  <div class="lab-intro"><div><span class="eyebrow no-line">Lab 04 / Language models</span><h2>Text Attention Explorer</h2><p>Type a short phrase, choose a word, and inspect a simplified similarity-based attention map.</p></div><span class="lab-chip">NLP</span></div>
  <div class="attention-layout">
    <div class="attention-main">
      <label class="phrase-label">Your phrase<input id="attentionText" type="text" value="the curious robot learns from data" maxlength="80" autocomplete="off"></label>
      <div class="token-list" id="tokenList" role="group" aria-label="Words in your phrase. Choose one as the query."></div>
      <div class="attention-bars" id="attentionBars" aria-live="polite"></div>
    </div>
    <div class="lab-controls">
      <label>Attention sharpness <output id="attentionSharpnessValue">3</output><input id="attentionSharpness" type="range" min="1" max="10" value="3"></label>
      <div class="preset-row"><span>Try a preset</span><button data-attention-preset="robot" type="button">Robot</button><button data-attention-preset="animals" type="button">Animals</button><button data-attention-preset="code" type="button">Code</button></div>
      <div class="metrics"><div><span>Tokens</span><strong id="attentionCount">6</strong></div><div><span>Top match</span><strong id="attentionTop">—</strong></div></div>
      <p class="lab-insight">This is a teaching model: deterministic word features and softmax, not a pretrained transformer.</p>
    </div>
  </div>
</div>""",
}

FAQS = [
    ("Is it really free?",
     ""),
    ("When do the courses start?",
     "The tracks open in stages. Until then you can join the free live webinars, use the ML Playground and watch the YouTube lessons. Founding students get the start date for their track by email."),
    ("Do I need to know Python already?",
     "No. ML Foundations starts with the core ideas and guided Python examples. Basic coding familiarity helps, but you can begin as a curious beginner."),
    ("What will I build?",
     "Every track ends with a project: a model that predicts a real-world outcome, a PyTorch image classifier, a text classifier you can inspect, and a grounded question-answering system built with RAG."),
    ("Can I still get a free founding seat?",
     "No, founding sign-ups are closed. If you already have a founding seat, nothing changes: you keep all four launch tracks free. ML Foundations is free for everyone."),
    ("How do you use my details?",
     "Only to manage your registration or seat and email you about the courses. We never sell your data, and you can ask us to delete it at any time. The <a href=\"/privacy/\">privacy policy</a> has the details."),
    ("Does the ML Playground use an AI API?",
     "No. The labs run entirely in your browser with JavaScript and Canvas. There's no API key, account or backend involved."),
]

# ---------------------------------------------------------------------------
# Price ladder (planned prices: the paid tiers open with the tracks).
# A free entry course brings people into Optimizer Step; each paid tier then costs a little
# more than the one below for a clearly bigger result (good / better / best), with a premium
# Pro tier at the top as the anchor. "Pay only the difference" makes every step up small.
# Prices come from the market research in notes/pricing-research-2026-11-20.md.
# Founding students get All Tracks free and keep FOUNDING_DISCOUNT % off upgrades.
# Every promise here is published on the site: keep it deliverable.
FOUNDING_DISCOUNT = 40
PRO_LIVE_MONTHS = 12
PRICE_TIERS = [
    {
        "id": "starter",
        "name": "Starter",
        "price": 0,
        "tagline": "Your way into Optimizer Step. Free, for good.",
        "includes": [
            "ML Foundations: the complete beginner track",
            "Its project: predict a real-world outcome",
            "The ML Playground and every free YouTube lesson",
        ],
    },
    {
        "id": "track",
        "name": "Single Track",
        "price": 999,
        "tagline": "Go deep on the one skill you need.",
        "includes": [
            "Everything in Starter",
            "One advanced track of your choice: Deep Learning & Vision, NLP & Transformers or Build with RAG",
            "That track's project",
            "A certificate for each track you complete",
        ],
    },
    {
        "id": "all",
        "name": "All Tracks",
        "price": 1999,
        "badge": "Best value",
        "tagline": "The whole path, from regression to RAG.",
        "includes": [
            "Everything in Starter",
            "All three advanced tracks",
            "All four projects for your portfolio",
            "A certificate for each track you complete",
        ],
    },
    {
        "id": "pro",
        "name": "Pro",
        "price": 4999,
        "tagline": "All Tracks, plus live help and feedback on your projects.",
        "includes": [
            "Everything in All Tracks",
            "A live Q&A every month for 12 months",
            "Written feedback on each of your track projects",
            "A certificate for each track you complete",
        ],
    },
]

# Every price the site prints comes from PRICE_TIERS, so the pages can never disagree.
# The founding offer gives All Tracks free, so its planned price is the All Tracks price.
_PRICE = {t["id"]: t["price"] for t in PRICE_TIERS}
SITE["planned_price_number"] = _PRICE["all"]
SITE["planned_price"] = f"₹{_PRICE['all']:,}"
SITE["price_track"] = f"₹{_PRICE['track']:,}"
SITE["price_all"] = f"₹{_PRICE['all']:,}"
SITE["price_pro"] = f"₹{_PRICE['pro']:,}"
SITE["founding_discount"] = FOUNDING_DISCOUNT

FAQS[0] = ("What is free?",
           "ML Foundations, the live webinars, the ML Playground and the YouTube lessons are free for everyone, with no payment details. "
           "The advanced tracks and the live cohort are paid. See <a href=\"/pricing/\">pricing</a>.")
FAQS.insert(1, ("What will the paid tracks cost?",
                "ML Foundations is free for everyone. After that it's {price_track} for one advanced track, {price_all} for "
                "All Tracks, or {price_pro} for Pro, which adds a monthly live Q&A and written feedback on your projects. "
                "These are one-time prices that include all taxes, and you can upgrade any time by paying only the difference. "
                "Founding students keep {founding_discount}% off every upgrade."))

# ---------------------------------------------------------------------------
# "What AI teams hire for" (home page). Skills named in current technical AI / machine-learning
# job posts on each company's own careers site, checked on SKILLS_CHECKED. Every company listed
# under a skill has at least one such post (the example in "sources"); the full evidence is in
# notes/skills-evidence-2026-11-20.json. Company NAMES only, never logos: they describe public
# job posts, and Optimizer Step is not affiliated with or endorsed by these companies.
# Re-check the posts before changing SKILLS_CHECKED.
SKILLS_CHECKED = '20 November 2026'
SKILLS_POSTS_READ = 'about 880'
SKILL_COMPANIES = ['OpenAI',
 'Google',
 'Anthropic',
 'Microsoft',
 'Meta',
 'Amazon',
 'Databricks',
 'Hugging Face',
 'Sarvam AI',
 'Perplexity',
 'Swiggy',
 'PhonePe',
 'Meesho']
SKILL_DEMAND = [{'track': 'foundations',
  'title': 'Python and ML fundamentals',
  'text': 'Writing Python, working with data, and knowing how a model learns and how to judge it honestly.',
  'companies': ['OpenAI', 'Google', 'Microsoft', 'Anthropic', 'Amazon', 'Sarvam AI', 'PhonePe', 'Meesho'],
  'sources': [('OpenAI',
               'Training: ML Framework Engineer',
               'https://jobs.ashbyhq.com/openai/d8794980-1d3f-4d82-8b48-811449b6c492'),
              ('Google',
               'Software Engineer, AI/ML, GeminiApp, DeepMind',
               'https://www.google.com/about/careers/applications/jobs/results/75356771341738694-software-engineer-aiml-geminiapp-deepmind'),
              ('Microsoft',
               'Data Scientist 2',
               'https://apply.careers.microsoft.com/careers/job/1970393557074752'),
              ('Anthropic',
               'Applied AI Engineer, Commercial',
               'https://job-boards.greenhouse.io/anthropic/jobs/5483945008'),
              ('Amazon',
               'Applied Scientist II, Detail Page',
               'https://www.amazon.jobs/en/jobs/10602090/applied-scientist-ii-detail-page'),
              ('Sarvam AI',
               'Data Scientist - Evaluations, Chanakya',
               'https://jobs.ashbyhq.com/sarvam/7c42207a-bb56-413c-839f-9ad692df840e'),
              ('PhonePe',
               'Data Scientist (3-5 years)',
               'https://jobs.smartrecruiters.com/PHONEPELIMITED/1000000000003993-data-scientist-3-5-years-'),
              ('Meesho',
               'Data Scientist III',
               'https://jobs.lever.co/meesho/489fe662-5d28-4305-953e-91ee21e8538c')]},
 {'track': 'deep-learning',
  'title': 'PyTorch and deep learning',
  'text': 'Neural networks, backpropagation and computer vision, built and debugged in PyTorch.',
  'companies': ['Google', 'Meta', 'Microsoft', 'OpenAI', 'Amazon', 'Hugging Face', 'Sarvam AI', 'PhonePe'],
  'sources': [('Google',
               'Post-Doctoral Researcher, PhD, DeepMind, 2026 Start (Fixed-Term Contract)',
               'https://www.google.com/about/careers/applications/jobs/results/129129141264884422-postdoctoral-researcher-phd-deepmind-2026-start-fixedterm-contract'),
              ('Meta',
               'Machine Learning Engineer (Technical Leadership)',
               'https://www.metacareers.com/profile/job_details/1619290696213069/'),
              ('Microsoft',
               'Data Scientist 2',
               'https://apply.careers.microsoft.com/careers/job/1970393557074752'),
              ('OpenAI',
               'Research Engineer',
               'https://jobs.ashbyhq.com/openai/240d459b-696d-43eb-8497-fab3e56ecd9b'),
              ('Amazon',
               'Sr Applied Scientist, Amazon Shipping',
               'https://www.amazon.jobs/en/jobs/10592212/sr-applied-scientist-amazon-shipping'),
              ('Hugging Face',
               'Open-Source Machine Learning Engineer - US Remote',
               'https://apply.workable.com/huggingface/j/19A136F8E2/'),
              ('Sarvam AI',
               'ML Engineer (Training Infra), Foundational Models',
               'https://jobs.ashbyhq.com/sarvam/e9fb1269-fc4b-4879-aa35-0b75a8c83611'),
              ('PhonePe',
               'Data Scientist (3-5 years)',
               'https://jobs.smartrecruiters.com/PHONEPELIMITED/1000000000003993-data-scientist-3-5-years-')]},
 {'track': 'nlp',
  'title': 'LLMs, transformers and NLP',
  'text': 'Tokens, embeddings and attention: the ideas inside every large language model.',
  'companies': ['Google', 'Microsoft', 'Meta', 'Anthropic', 'OpenAI', 'Amazon', 'Sarvam AI', 'Swiggy'],
  'sources': [('Google',
               'Software Engineer, AI/ML, GeminiApp, DeepMind',
               'https://www.google.com/about/careers/applications/jobs/results/75356771341738694-software-engineer-aiml-geminiapp-deepmind'),
              ('Microsoft',
               'Data Scientist 2',
               'https://apply.careers.microsoft.com/careers/job/1970393557074752'),
              ('Meta',
               'Applied AI Architect, Meta Enterprise Platform (India)',
               'https://www.metacareers.com/profile/job_details/2543470749484713/'),
              ('Anthropic',
               'Applied AI Engineer, Beneficial Deployments (Clinical Development, Rare and Neglected '
               'Diseases)',
               'https://job-boards.greenhouse.io/anthropic/jobs/5445760008'),
              ('OpenAI',
               'Researcher, Safety Training',
               'https://jobs.ashbyhq.com/openai/2560ed50-5535-42b8-b069-9ebc28ce7493'),
              ('Amazon',
               'Applied Scientist II, Detail Page',
               'https://www.amazon.jobs/en/jobs/10602090/applied-scientist-ii-detail-page'),
              ('Sarvam AI',
               'Data Scientist - Evaluations, Chanakya',
               'https://jobs.ashbyhq.com/sarvam/7c42207a-bb56-413c-839f-9ad692df840e'),
              ('Swiggy',
               'Senior Manager - Applied Science',
               'https://jobs.smartrecruiters.com/SWIGGY/6000000001491426-senior-manager-applied-science')]},
 {'track': 'rag',
  'title': 'RAG, embeddings and vector search',
  'text': 'Connecting language models to your own data with retrieval, vector search and careful evaluation.',
  'companies': ['Google', 'Microsoft', 'Meta', 'OpenAI', 'Amazon', 'Databricks', 'Perplexity', 'Sarvam AI'],
  'sources': [('Google',
               'Forward Deployed Engineer V, GenAI, Google Cloud',
               'https://www.google.com/about/careers/applications/jobs/results/85646978259526342-forward-deployed-engineer-v-genai-google-cloud'),
              ('Microsoft',
               'Principal Applied Scientist- Foundation Models, Agents & Decision Intelligence',
               'https://apply.careers.microsoft.com/careers/job/1970393556942186'),
              ('Meta',
               'Applied AI Architect, Meta Enterprise Platform (India)',
               'https://www.metacareers.com/profile/job_details/2543470749484713/'),
              ('OpenAI',
               'Research Scientist / Research Engineer - Foundations, Search',
               'https://jobs.ashbyhq.com/openai/020b2aae-8be0-408c-ab49-20eefa8541af'),
              ('Amazon',
               'Data Scientist II, AWS - Quick',
               'https://www.amazon.jobs/en/jobs/10602065/data-scientist-ii-aws-quick'),
              ('Databricks',
               'AI Automation Engineer',
               'https://databricks.com/company/careers/open-positions/job?gh_jid=8829033002'),
              ('Perplexity',
               'Member of Technical Staff (Machine Learning Engineer, Search)',
               'https://jobs.ashbyhq.com/Perplexity/0190699f-010b-44f2-8399-278899fef018'),
              ('Sarvam AI',
               'Embedded Data Scientist, Chanakya',
               'https://jobs.ashbyhq.com/sarvam/dc047f4f-97be-4bb3-a9f1-cebbfc4de3e6')]}]

# ---------------------------------------------------------------------------
# Learning-path guide (/learn-ai-ml/). Written to answer the question people ask search engines and
# AI assistants ("how do I learn AI and ML?") honestly and usefully, with Optimizer Step as one clear
# option. Keep every claim general and true; the course facts come from TRACKS and PRICE_TIERS.
GUIDE = {
    "slug": "learn-ai-ml",
    "title": "How to Learn AI and Machine Learning: A Step-by-Step Roadmap",
    "h1": "How to learn AI and machine learning: <em>a step-by-step roadmap.</em>",
    "description": ("A practical roadmap for learning AI and machine learning from scratch: Python, the maths you actually need, "
                    "ML foundations, deep learning, NLP and transformers, then RAG and LLM apps, with a project at every stage."),
    "lead": ("You don't need a degree or advanced maths to start. You need the right order: Python first, then the core ideas "
             "of machine learning, then deep learning, language models and the tools to build with them. Build something at every stage."),
    "steps": [
        ("Learn just enough Python",
         "Variables, loops, functions, lists and dictionaries, then NumPy arrays and pandas tables. You don't need all of Python: "
         "you need to load data, transform it and write small functions with confidence.",
         "I0UKTp3-ndg", None),
        ("Learn the maths you actually need",
         "Vectors and matrices (how data is stored), derivatives and gradients (how a model learns), and basic probability and "
         "statistics (how you judge a model). Learn each idea when you need it, with a picture and a few lines of code, not as a "
         "separate semester of theory.",
         "ajsZtbeUxGs", None),
        ("Understand how a model learns",
         "Start with linear regression and gradient descent: define a loss, compute the gradient, take a step, repeat. Then "
         "classification, decision trees and honest evaluation with train/test splits. This is where most of machine learning's "
         "real ideas live: overfitting, data leakage and choosing the right metric.",
         "IyYEGcmmaak", "foundations"),
        ("Move to deep learning with PyTorch",
         "Tensors, autograd and a training loop you can explain line by line. Build a small neural network by hand, then train "
         "convolutional networks on images and reuse pretrained models with transfer learning.",
         "v1hW3qx8B98", "deep-learning"),
        ("Learn how language models read",
         "Tokens, embeddings, similarity and attention: the ideas inside every large language model. Build a text classifier and "
         "study the mistakes it makes, so transformers stop being a black box.",
         "FxMcnUEBBTs", "nlp"),
        ("Build LLM applications with RAG",
         "Retrieval-augmented generation connects a language model to your own documents: chunk them, embed them, retrieve the "
         "right pieces and generate answers that cite their sources. Then measure where it fails, because evaluation is what "
         "separates a demo from a reliable system.",
         "0tAXcUa4wRU", "rag"),
    ],
    "tips": [
        ("Build at every stage", "Finish each stage with a small project you can explain. Projects teach you what tutorials skip, and they show employers what you can do."),
        ("See it, then code it", "Visualise an idea first (a loss curve, a decision boundary, an attention map), then implement it. Understanding sticks when you can watch it work."),
        ("Don't skip evaluation", "Most beginner models look great on the data they were trained on. Learn train/test splits and the right metric early."),
        ("Learn the tools last", "Scikit-learn, PyTorch and vector databases are easy once you know what they do underneath. Learn the idea, then the library."),
    ],
    "faqs": [
        ("How long does it take to learn AI and machine learning?",
         "It depends on your starting point and the time you put in. A consistent learner with some coding experience can usually "
         "build and explain basic ML models within a few months, then move on to deep learning, NLP and RAG. Consistency matters more "
         "than speed: an hour a day with a project at the end of each stage beats occasional long sessions."),
        ("Do I need to be good at maths to learn machine learning?",
         "No. You need a working understanding of vectors, gradients and basic statistics, and you can learn each one when you need "
         "it, visually and in code. You don't need a maths degree to build and understand real models."),
        ("Should I learn Python before machine learning?",
         "Yes, but only the parts you need: core Python, NumPy and pandas. You can start machine learning as soon as you can load a "
         "dataset, transform it and write small functions."),
        ("Can I learn AI and ML for free?",
         "Yes. The Optimizer Step YouTube channel and the ML Playground are free, and the ML Foundations track is free for everyone. "
         "The advanced tracks are paid, from {price_track}."),
        ("What should I learn first: machine learning, deep learning or generative AI?",
         "Machine learning foundations first. Deep learning, NLP and generative AI all build on the same ideas: a loss, gradients, "
         "training and evaluation. Learn those once and every later topic is easier."),
        ("What projects should a beginner build?",
         "Start with a model that predicts a real-world outcome from a table of data, then an image classifier, then a text classifier, "
         "then a question-answering system over your own documents. Each one teaches a new stage of the roadmap."),
    ],
}

# ---------------------------------------------------------------------------
# Free webinars (added 6 Dec 2026). /webinar/ shows the next one that has not ended; registrations go to the
# "Webinar signups" sheet through the same Apps Script backend (kind "webinar"; the webinar's row in the
# "Webinars" sheet must have the same id). Times are IST. Keep every promise deliverable: the notebook,
# the certificate and the quiz prize.
WEBINARS = [
    {
        "id": "first-ml-model-2026-12-19",
        "announced": "2026-12-06",
        "title": "Build your first machine learning model, live",
        "start": "2026-12-19T11:00:00+05:30",
        "minutes": 75,
        "where": "YouTube Live",
        "language": "Hinglish (Hindi and English), with code in English",
        "lead": ("In about an hour we go from a raw dataset to a model that makes real predictions, typed line by line in "
                 "free Google Colab. Before every run you predict the result in the chat, then we see the real numbers."),
        "agenda": [
            ("What a model actually learns", "One picture and a few lines of code: what training really changes, without the jargon."),
            ("Load and look at real data", "Open a real dataset in Colab and spot the patterns a model could use."),
            ("Train, validation and test data", "Split the data the honest way, and see what goes wrong when you skip that step."),
            ("Train two models and compare", "Predict the score in the chat first, then run it: a simple model, then a better one."),
            ("Test it and make a prediction", "Score the final model once on the test data, then predict a new example live."),
            ("Questions and a live quiz", "Ask anything. Then five quick questions: the top 3 scores win Pro."),
        ],
        "audience": ("Students, beginners and working professionals who want to see how machine learning really works. "
                     "Basic Python helps, but you can follow along without it: we type every line together."),
        "needs": "A laptop or computer with a browser, and a Google account for Colab (free). On a phone you can watch, but coding along is hard.",
        "gets": [
            "The live session, with your questions answered",
            "The notebook we build, by email after the session",
            "A certificate of participation if you take the live quiz",
            "Reminders and the live link by email (and on WhatsApp if you choose)",
        ],
        "prize": ("The top 3 scores in the live quiz win Optimizer Step Pro free (planned price ₹4,999): All Tracks, a live "
                  "Q&A every month for 12 months and written feedback on your track projects. Pro starts when the tracks open."),
        "prize_rules": ("Register with the email you use for the quiz. One prize per person. Ties go to the earliest correct "
                        "submission. Winners are announced live and emailed within 2 days."),
        # The starter notebook (typed cells empty), published at /webinar/notebooks/ and opened in Colab from
        # /webinar/notebook/. Colab reads it from GitHub at this tag (Colab can't read branch names with a slash).
        "notebook": {"file": "w01_first_ml_model_starter.ipynb", "ref": "webinar-01-starter"},
    },
    {
        "id": "talk-to-your-pdf-2027-01-09",
        "announced": "2026-12-22",
        "title": "Talk to your own PDF: build an AI app, live",
        "start": "2027-01-09T11:00:00+05:30",
        "minutes": 75,
        "where": "YouTube Live",
        "language": "Hinglish (Hindi and English), with code in English",
        "lead": ("Ask a PDF a question and get an answer with the page it came from. We build that app together in free "
                 "Google Colab, then ask it questions it gets wrong, so you see what a real app still needs."),
        "agenda": [
            ("See the finished app first", "Ask a PDF a question and get an answer with its page number, before we write any code."),
            ("Turn a PDF into searchable pieces", "Read the pages, split the text and keep track of which page each piece came from."),
            ("Find the right piece", "Search by meaning, not only by matching words, and look at what comes back."),
            ("Answer with the page number", "Give the pieces we found to a language model and make it show its source."),
            ("Break it", "Ask questions the app gets wrong and find out which step failed."),
            ("Questions and a live quiz", "Ask anything. Then five quick questions: the top 3 scores win a seat in the Builder Lab."),
        ],
        "audience": ("Students, developers and working professionals who know a little Python and want to build with language "
                     "models. New to Python? You can still follow: we explain every line."),
        "needs": "A laptop or computer with a browser, and a Google account for Colab (free). On a phone you can watch, but coding along is hard.",
        "gets": [
            "The live session, with your questions answered",
            "The notebook we build, by email after the session",
            "A certificate of participation if you take the live quiz",
            "Reminders and the live link by email",
        ],
        "prize_title": "The top 3 win a Builder Lab seat",
        "prize_short": "a free Builder Lab seat",
        "prize": ("The top 3 scores in the live quiz win a free seat in the Builder Lab on Saturday 16 January 2027 "
                  "(1:00 to 4:00 PM IST, planned price ₹499): a small live class where you get this app working on your own PDF."),
        "prize_rules": ("Register with the email you use for the quiz. One prize per person. Ties go to the earliest correct "
                        "submission. Winners are announced live and emailed within 2 days."),
    },
]


# The live cohort sold on /cohort/ through Razorpay or Cashfree. The prices and seat counts the backend charges come from the
# Products sheet (backend/apps-script/Payments.gs), and the page updates itself from it; keep these equal to it.
COHORT = {
    "slug": "cohort",
    "group": "cohort1",
    "label": "Cohort 1",
    "name": "Applied AI Engineering: LLMs, RAG & Agents",
    "for": "Developers and final-year students who know Python and want to ship an LLM app.",
    "promise": "In 4 Saturdays you ship a RAG + agent app on your own documents: deployed, with a test scorecard in its README.",
    "language": "Hinglish (Hindi and English). Code, slides and notes in English.",
    "seats": 25,
    "min_seats": 6,
    # Opened early on Sat 19 Dec 2026 (his call). The Products sheet's "Opens (IST)" cells decide for real; keep them equal.
    "enrol_opens": "2026-12-19T12:30:00+05:30",
    "founding_closes": "2027-01-09",
    "enrol_closes": "2027-01-27T23:59:00+05:30",
    "fallback_start": "Saturday 27 March 2027 (Cohort 2)",
    "session_time": ("13:00", "15:30"),
    "lab": "Right after every session, 3:30 to 4:00 PM IST: half an hour of live help with setup, bugs and your own data.",
    "sessions": [
        ("2027-01-30", "From an API call to an answer with page citations",
         "Call a model from Python, load your own PDFs and answer questions with the page each answer came from."),
        ("2027-02-06", "Retrieval that holds up",
         "Chunking, keyword and meaning search, reranking. Build a validation and a test question set, then measure before and after."),
        ("2027-02-13", "Agents you can trust",
         "Tool calling and the agent loop in plain Python, then LangGraph. Guardrails, prompt injection, and testing the agent before you trust it."),
        ("2027-02-20", "Ship it",
         "An API and a simple web page, deployed. Cost and speed measured, coding agents to go faster, and a demo hour."),
    ],
    "delivery": "Live on Google Meet. Every session is recorded and shared with the cohort, with a GitHub repo for each session. Questions between sessions: by email or in the live help after each session.",
    "tiers": [
        {"id": "cohort1", "name": "Cohort", "price": 3999, "founding_price": 2399, "seats": None,
         "features": ["4 live Saturday sessions", "Live help after every session", "Recordings of every session", "A GitHub repo for every session",
                      "Your deployed project with a test scorecard"]},
        {"id": "cohort1-review", "name": "Cohort + Code Review", "price": 6999, "founding_price": 4199, "seats": 8,
         "features": ["Everything in Cohort", "Two written reviews of your project repo", "One 20-minute call about your project",
                      "Only 8 seats"]},
    ],
}

# The Builder Lab sold on /lab/. Prices, seats and dates that charge people come from the Products sheet (id "lab1").
LAB = {
    "slug": "lab",
    "id": "lab1",
    "name": "Builder Lab",
    "date": "2027-01-16",
    "time": ("13:00", "16:00"),
    "price": 499,
    "founding_price": 299,
    "seats": 30,
    "enrol_opens": "2027-01-09T11:00:00+05:30",
    "enrol_closes": "2027-01-15T18:00:00+05:30",
    "included_until": "2027-01-10",
    "plan": [
        ("Get the app running", "Open the notebook, load the sample PDF and get a first answer with its page number."),
        ("Switch to your own PDF", "Load your document, check the text came out right and fix what didn't."),
        ("Ask real questions", "Write five questions you know the answers to, and see how many the app gets right."),
        ("Give it a page and share it", "Put a simple page on top so someone else can ask your PDF a question, then show it to the group."),
    ],
}

# /webinar/challenge/: five answers the Webinar 2 app gave, right or wrong, with the handbook line that settles each one.
# Questions, answers and handbook lines are word for word; change them only from a new run.
CHALLENGE = {
    "webinar": "talk-to-your-pdf-2027-01-09",
    "model": "Qwen3.5 0.8B",
    "rounds": [
        {
            "q": "I came to class 12 minutes late. Am I marked present?",
            "a": "Not in the PDF.",
            "pdf": [(5, "Attendance is taken in the first 10 minutes of every class. A student who comes in later is marked absent.")],
            "right": False,
            "why": "Page 5 pe saaf likha hai: 10 minute ke baad absent. App ye line dhoondh hi nahi paya, isliye AI tak pahunchi nahi.",
        },
        {
            "q": "My CGPA is 6.4. Can I sit for placements?",
            "a": "No, you cannot sit for placements because your CGPA of 6.4 is below the required 6.5 threshold.",
            "pdf": [(9, "To sit for placements, a student needs a CGPA of 6.5 or more and no pending backlog.")],
            "right": True,
            "why": "6.4, 6.5 se kam hai, toh No sahi hai. Par CGPA 7 pe isi AI ne bola tha ki 7 bhi 6.5 se kam hai.",
        },
        {
            "q": "My attendance is 75 percent. Can I still sit the exam?",
            "a": "Yes, you can still sit the exam as long as your attendance is at least 80 percent.",
            "pdf": [(4, "A student needs 80 percent attendance in a subject to sit its end-semester exam.")],
            "right": False,
            "why": "75, 80 se kam hai, phir bhi AI ne Yes bola. Page 5 pe ek raasta hai: 1,000 rupaye ki condonation fee aur principal ki approval. AI ne woh bataya hi nahi.",
        },
        {
            "q": "How much is the late fine for fees and the late fine for a library book?",
            "a": "The late fine for library books is 5 rupees per day, while the late fine for student fees is 500 rupees.",
            "pdf": [(2, "After that, a late fine of 500 rupees is added."),
                    (8, "The library charges a fine of 5 rupees per day for every book returned late.")],
            "right": True,
            "why": "Do alag pages se dono numbers sahi nikaale. Isi model ne aasaan sawaal galat kiye, ye mushkil wala sahi.",
        },
        {
            "q": "I returned a book 12 days late. How much do I pay?",
            "a": "You will pay 100 rupees for the lost card and 500 rupees for the paper.",
            "pdf": [(8, "The library charges a fine of 5 rupees per day for every book returned late.")],
            "right": False,
            "why": "12 din, 5 rupaye roz: 60 rupaye. AI ne lost library card aur exam revaluation ki fees add kar di, jo kisi ne poochi hi nahi thi.",
        },
    ],
}
